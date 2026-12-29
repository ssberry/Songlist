"""잠근 묶음을 풀어 SQL은 /tmp/q.json에 두고, 딸린 파일은 비공개 저장소 tues에 올린다. 내용은 찍지 않는다."""
import base64, json, os, sys, urllib.request

sys.path.insert(0, "tools")
import import_pack

REF = os.environ["PROJECT_REF"]
pack = import_pack.unseal(sys.argv[1])
json.dump({"query": pack["sql"]}, open("/tmp/q.json", "w"))


def call(url, headers, data=None):
    req = urllib.request.Request(url, data=data, headers={"user-agent": "tues-board", **headers})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


if pack.get("files"):
    keys = json.loads(call(f"https://api.supabase.com/v1/projects/{REF}/api-keys?reveal=true",
                           {"authorization": "Bearer " + os.environ["SUPABASE_ACCESS_TOKEN"]}))
    key = next(k["api_key"] for k in keys if k.get("name") == "service_role" and k.get("api_key"))
    print("::add-mask::" + key)
    for f in pack["files"]:
        call(f"https://{REF}.supabase.co/storage/v1/object/tues/{f['path']}",
             {"apikey": key, "authorization": "Bearer " + key, "content-type": f["type"], "x-upsert": "true"},
             base64.b64decode(f["b64"]))
    print("파일", len(pack["files"]), "개 올림")
