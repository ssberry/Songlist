"""보관함 넣기 통로.

공개 저장소에는 악보를 올리지 않는다. 그래서 작업 묶음(악보 이미지 + 편집 상태)은 암호화해서만 올리고,
GitHub Actions가 저장소 Secrets로 풀어서 분석 서버(conti-analyze)를 통해 보관함에 넣는다.

- 푸는 열쇠(개인키)는 Secrets에서 매번 계산한다. 어디에도 저장하지 않는다.
- 잠그는 열쇠(공개키)는 실행 기록에 찍힌다. 공개돼도 풀 수는 없다.

쓰임:
  python tools/import_pack.py pubkey                 # 공개키 출력 (Actions 안에서)
  python tools/import_pack.py import import/*.bin    # 풀어서 보관함에 넣기 (Actions 안에서)
  python tools/import_pack.py seal <공개키> <묶음.json> <출력.bin>   # 잠그기 (어디서나)
"""
import base64, gzip, hashlib, json, os, sys, urllib.request, urllib.error
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes, serialization

MAGIC = b"CONTI1"
RAW = serialization.Encoding.Raw, serialization.PublicFormat.Raw


def private_key():
    seed = "|".join(os.environ.get(n, "") for n in ("SUPABASE_ACCESS_TOKEN", "ANTHROPIC_API_KEY"))
    if len(seed) < 40:
        sys.exit("Secrets가 없습니다")
    return X25519PrivateKey.from_private_bytes(hashlib.sha256(("conti-import|" + seed).encode()).digest())


def derive(shared, eph_pub, pub):
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"conti-import" + eph_pub + pub).derive(shared)


def seal(pub_b64, src, dst):
    pub = base64.b64decode(pub_b64)
    eph = X25519PrivateKey.generate()
    eph_pub = eph.public_key().public_bytes(*RAW)
    key = derive(eph.exchange(X25519PublicKey.from_public_bytes(pub)), eph_pub, pub)
    nonce = os.urandom(12)
    data = gzip.compress(open(src, "rb").read())
    open(dst, "wb").write(MAGIC + eph_pub + nonce + ChaCha20Poly1305(key).encrypt(nonce, data, MAGIC))


def unseal(path):
    b = open(path, "rb").read()
    if b[:6] != MAGIC:
        raise ValueError("형식이 다릅니다")
    eph_pub, nonce, ct = b[6:38], b[38:50], b[50:]
    priv = private_key()
    pub = priv.public_key().public_bytes(*RAW)
    key = derive(priv.exchange(X25519PublicKey.from_public_bytes(eph_pub)), eph_pub, pub)
    return json.loads(gzip.decompress(ChaCha20Poly1305(key).decrypt(nonce, ct, MAGIC)))


def call(body):
    body["pass"] = os.environ["TEAM_PASS"]
    req = urllib.request.Request(os.environ["SERVER"], data=json.dumps(body).encode(), headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"error": "%s %s" % (e.code, e.read()[:200].decode("utf-8", "replace"))}


def strip_suffix(op, by_title):
    """제목 끝의 꼬리표(예: " (4부)")를 지운다. 곡마다 저장된 편집 상태를 읽어 제목만 바꿔 다시 저장한다(이미지는 그대로).
    한 번에 op["limit"]곡까지만 하고, 남은 곡은 같은 묶음을 다시 올리면 이어서 한다."""
    suf, left, fail = op.get("suffix") or "", int(op.get("limit") or 60), 0
    todo = sorted(t for t in by_title if suf and t.endswith(suf) and t[:-len(suf)].strip())
    for t in todo[:left]:
        new = t[:-len(suf)].strip()
        ld = call({"action": "load", "id": by_title[t]})
        row, st = ld.get("song") or {}, (ld.get("song") or {}).get("state")
        if "error" in ld or not isinstance(st, dict):
            fail += 1
            print("::error title=바꾸지 못함::%s: %s" % (t, ld.get("error", "편집 상태 없음")))
            continue
        st["title"] = new
        r = call({"action": "save", "id": by_title[t], "title": new, "key": row.get("key") or "", "bpm": row.get("bpm") or "", "state": st})
        if "error" in r:
            fail += 1
            print("::error title=바꾸지 못함::%s: %s" % (t, r["error"]))
        else:
            by_title[new] = by_title.pop(t)
            print("::notice title=제목 바꿈::%s <= %s" % (new, t))
    print("::notice title=꼬리표 지우기::%d곡 중 %d곡 처리, %d곡 남음" % (len(todo), min(len(todo), left), max(0, len(todo) - left)))
    return fail


def do_import(paths):
    have = call({"action": "list"})
    if "error" in have:
        sys.exit("보관함 목록을 읽지 못했습니다: %s" % have["error"])
    by_title = {s["title"]: s["id"] for s in have.get("songs", [])}
    fail = 0
    for p in paths:
        pack = unseal(p)
        for op in pack.get("ops", []):
            fail += strip_suffix(op, by_title) if op.get("op") == "strip_suffix" else 0
        for sg in pack.get("songs", []):
            st = sg.get("state") or {}
            body = {"action": "save", "title": sg.get("title", ""), "key": st.get("key", ""), "bpm": st.get("bpm", ""), "state": st}
            was = sg.get("was")  # 제목 바꾸기: 보관함에 "was" 제목으로 있는 곡을 찾아 새 제목과 편집 상태로 고친다
            old = by_title.get(was) if was else by_title.get(body["title"])
            if sg.get("dup") and not was:
                old = None  # "dup": true 이면 같은 제목이 있어도 새 곡으로 따로 넣는다(키가 다른 판)
            if was and not old:
                fail += 1
                print("::error title=넣지 못함::%s: 바꿀 곡 '%s'이 보관함에 없습니다" % (body["title"], was))
                continue
            if was and body["title"] != was and body["title"] in by_title:
                fail += 1
                print("::error title=넣지 못함::%s: 같은 제목이 이미 있어 '%s'의 제목을 바꾸지 않았습니다" % (body["title"], was))
                continue
            # "replace": true 이면 악보 이미지까지 바꾼다: 새 곡으로 먼저 넣고, 들어간 뒤에 옛 곡을 지운다
            swap = bool(old and sg.get("replace") and sg.get("image") and not was)
            if old and not swap:
                body["id"] = old  # 같은 제목이 이미 있으면 편집 상태만 바꾼다(악보 이미지는 그대로)
            else:
                body["image"] = sg["image"]
            r = call(body)
            n = len(st.get("items", []))
            if "error" in r:
                fail += 1
                print("::error title=넣지 못함::%s: %s" % (body["title"], r["error"]))
            elif swap:
                d = call({"action": "delete", "id": old})
                by_title[body["title"]] = r["id"]
                if "error" in d:
                    fail += 1
                    print("::error title=옛 곡이 남음::%s: 새 악보는 넣었지만 옛 곡을 지우지 못했습니다 (%s)" % (body["title"], d["error"]))
                else:
                    print("::notice title=악보까지 바꿈::%s (표시 %d개)" % (body["title"], n))
            else:
                if was and was != body["title"]:
                    by_title.pop(was, None)
                by_title[body["title"]] = r["id"]
                print("::notice title=%s::%s (표시 %d개)" % (("제목 바꿈" if was else "고쳐 넣음") if old else "새로 넣음", body["title"], n))
    sys.exit(1 if fail else 0)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "pubkey":
        print("CONTI_PUBKEY=" + base64.b64encode(private_key().public_key().public_bytes(*RAW)).decode())
    elif cmd == "import":
        do_import(sys.argv[2:])
    elif cmd == "seal":
        seal(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        sys.exit(__doc__)
