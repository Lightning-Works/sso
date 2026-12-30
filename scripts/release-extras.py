#!/usr/bin/env python3
"""Sends the extra Portals (#778 to #1000) out of the GoBanq vault, each with its Arweave art link, locked for good.

  python3 -I scripts/release-extras.py --to <wallet>                  looks only: what's ready and what isn't
  python3 -I scripts/release-extras.py --to <wallet> --from 778 --upto 780 --go     really sends those

Runs on Geoff's Mac: reads the art list from LW-SSO's database and asks GoBanq over ssh, so no key is stored here.
Safe to run again: each Portal has one fixed claim name, so it can't go out twice or to a second wallet.
"""
import argparse, base64, json, os, re, subprocess, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

PROJECT = 'wemmrhypldubdplaohli'
SERVER = 'root@74.208.13.32'
NETS = {  # the vault set, GoBanq's port on the server, and a public Solana address to check the result with
    'devnet': ('mir_bWBW8VARTCc_', 3894, 'https://api.devnet.solana.com'),
    # 'mainnet': add its set and port once the real vault exists
}
FIRST, LAST = 778, 1000
B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

# Signs with the login that lives on the server. It never leaves there.
REMOTE = r'''
import {readFileSync} from "node:fs";import {createHash,createHmac,randomBytes} from "node:crypto"
const {net,port,calls}=JSON.parse(Buffer.from(process.argv[2],"base64").toString())
const c=JSON.parse(readFileSync(`/var/lib/gobanq-assets/${net}/admin-credentials.json`))
const out=[]
for(const [m,p,b,idem] of calls){const body=b?JSON.stringify(b):"",ts=String(Date.now()),n=randomBytes(18).toString("base64url")
const sig=createHmac("sha256",c.secret).update([m,p,ts,n,createHash("sha256").update(body).digest("hex")].join("\n")).digest("hex")
const r=await fetch(`http://127.0.0.1:${port}${p}`,{method:m,headers:{"content-type":"application/json","x-gobanq-app":c.appId,"x-gobanq-timestamp":ts,"x-gobanq-nonce":n,"x-gobanq-signature":sig,...(idem?{"idempotency-key":idem}:{})},body:b?body:undefined})
out.push(await r.json())}
console.log(JSON.stringify(out))
'''


def b58decode(s):
    n = 0
    for ch in s:
        n = n * 58 + B58.index(ch)
    return n.to_bytes(32, 'big')


def gobanq(net, calls):
    arg = base64.b64encode(json.dumps({'net': net, 'port': NETS[net][1], 'calls': calls}).encode()).decode()
    r = subprocess.run(['ssh', '-o', 'BatchMode=yes', SERVER, f'/opt/gobanq/node22/bin/node --input-type=module - {arg}'], input=REMOTE, capture_output=True, text=True, timeout=100)
    if r.returncode:
        sys.exit('GoBanq not reached: ' + r.stderr[-300:])
    return json.loads(r.stdout)


def listed(net, path):
    [answer] = gobanq(net, [['GET', path, None, None]])
    if 'items' not in answer:
        sys.exit('GoBanq said: ' + json.dumps(answer)[:300])
    return answer['items']


def art_links(net):
    token = re.search(r'SUPABASE_ACCESS_TOKEN=["\']?([^"\'\n]+)', open(os.path.expanduser('~/.kinetink-deploy.env')).read()).group(1)
    sql = f"select token_id, uri from portal_art where dest_chain='solana' and dest_network='{net}' and uri is not null and token_id >= {FIRST}"
    req = urllib.request.Request(f'https://api.supabase.com/v1/projects/{PROJECT}/database/query', json.dumps({'query': sql}).encode(),
                                 {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', 'User-Agent': 'curl/8'})
    return {r['token_id']: r['uri'] for r in json.load(urllib.request.urlopen(req, timeout=30))}


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'curl/8'}), timeout=40).read()


def problem(item, uri):
    """None when this one can go: its link opens on Arweave now, and says the right number and tier."""
    if item['status'] != 'vault':
        return {'released': 'already sent', 'releasing': 'on its way'}.get(item['status'], item['status'])
    if not uri:
        return 'art not stored yet'
    try:
        nft = json.loads(fetch(uri))
        tier = next(a['value'] for a in nft['attributes'] if a['trait_type'] == 'Tier')
        if nft['name'] != f"LW Portal #{item['number']}" or tier != item['tier']:
            return 'ART DOES NOT MATCH THIS PORTAL'
        for f in [nft['image'], nft['animation_url']]:
            if len(fetch(f)) < 1000:
                return 'a file is empty'
    except Exception as e:
        return f'art not readable on Arweave yet ({e})'
    return None


def on_chain(net, items, to, links):
    """Reads each one back from Solana: right wallet, right link, locked for good."""
    good = 0
    for i in range(0, len(items), 100):
        part = items[i:i + 100]
        body = {'jsonrpc': '2.0', 'id': 1, 'method': 'getMultipleAccounts', 'params': [[x['asset'] for x in part], {'encoding': 'base64', 'commitment': 'confirmed'}]}
        req = urllib.request.Request(NETS[net][2], json.dumps(body).encode(), {'Content-Type': 'application/json', 'User-Agent': 'curl/8'})
        for x, acc in zip(part, json.load(urllib.request.urlopen(req, timeout=30))['result']['value']):
            data = base64.b64decode(acc['data'][0]) if acc else b''
            wrong = [w for w, ok in [('wallet', data[1:33] == b58decode(to)), ('art link', links[x['number']].encode() in data),
                                     ('lock', bytes([12, 4, 1, 0, 0, 0, 12, 0]) in data)] if not ok]
            print(f"  #{x['number']} " + ('checked on Solana: right wallet, right art, locked' if not wrong else 'WRONG: ' + ', '.join(wrong)))
            good += not wrong
    return good


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--to', required=True)
    a.add_argument('--net', default='devnet', choices=list(NETS))
    a.add_argument('--from', dest='first', type=int, default=FIRST)
    a.add_argument('--upto', type=int, default=LAST)
    a.add_argument('--go', action='store_true')
    o = a.parse_args()
    if not re.fullmatch(f'[{B58}]{{32,44}}', o.to) or not (FIRST <= o.first <= o.upto <= LAST):
        sys.exit('That wallet or range is not valid.')
    base = f'/v1/mirrors/sets/{NETS[o.net][0]}/items'
    span = f'?from={o.first}&to={o.upto}'
    items = sorted(listed(o.net, base + span), key=lambda i: i['number'])
    links = art_links(o.net)
    with ThreadPoolExecutor(8) as pool:
        why = list(pool.map(lambda i: problem(i, links.get(i['number'])), items))
    ready = [i for i, w in zip(items, why) if w is None]
    for i, w in zip(items, why):
        print(f"  #{i['number']} {i['tier']}: {w or 'ready'}")
    print(f'{len(ready)} ready of {o.upto - o.first + 1} asked for ({o.upto - o.first + 1 - len(items)} not made yet). Network: {o.net}. To: {o.to}')
    if not o.go or not ready:
        print('Nothing was sent.')
        return
    for i in range(0, len(ready), 10):
        part = ready[i:i + 10]
        answers = gobanq(o.net, [['POST', f"{base}/{x['number']}/release", {'to': o.to, 'claimRef': f"extra-{x['number']}", 'uri': links[x['number']], 'lock': True}, f"extra-{x['number']}-{int(time.time())}"] for x in part])
        for x, r in zip(part, answers):
            if 'item' not in r:
                sys.exit(f"#{x['number']} refused, stopped here: {json.dumps(r)[:300]}")
    numbers = {x['number'] for x in ready}
    for _ in range(20):
        time.sleep(3)
        now = [i for i in listed(o.net, base + span) if i['number'] in numbers]
        if all(i['status'] == 'released' for i in now):
            break
    done = sorted((i for i in now if i['status'] == 'released'), key=lambda i: i['number'])
    good = on_chain(o.net, done, o.to, links)
    print(f'{good} of {len(ready)} sent and checked.' + ('' if good == len(ready) else ' Run it again to see the rest.'))


main()
