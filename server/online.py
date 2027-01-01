#!/usr/bin/env python3
"""蛛-重构版 在线人数。只用 Python 自带的东西，不用数据库，也不写日志。

插件每 4 分钟发来一行 {"id": 随机编号, "v": 版本号}，10 分钟没再发就算离线，
回 {"all": 总人数, "ver": 和它同版本的人数}。每 10 分钟把当时的人数记进一个小文件，
给折线图用，只有人数，没有编号；谁都能从 /online/stats 看到。网络地址只用来限制一个地址能占几个编号，
打乱以后放在内存里，不落盘，重启就没了。
用法：PORT=8080 STATE_DIRECTORY=放记录的文件夹 python3 online.py"""
import asyncio, hashlib, ipaddress, json, os, re, time, urllib.request

PORT = int(os.environ.get('PORT', '8080'))
ALIVE = float(os.environ.get('ALIVE', '600'))      # 多少秒没心跳算离线
PER_IP = int(os.environ.get('PER_IP', '60'))       # 一个地址最多几个编号：同一个宿舍、网吧、手机基站会共用地址
MOST = 200000                                      # 最多记多少个，防止被塞满内存
ID, VERSION = re.compile(r'[0-9a-f]{32}'), re.compile(r'\d{1,4}(\.\d{1,4}){1,3}')
SALT = os.urandom(16)
STEP, KEEP = 600, 31 * 86400                       # 多久记一次人数，记多久
REPO = os.environ.get('REPO', 'kumomoe/kumo-pokecatch_helper_Hybrid')
FILE = os.path.join(os.environ.get('STATE_DIRECTORY', '.'), 'history.txt')
NAMES = os.path.join(os.environ.get('STATE_DIRECTORY', '.'), 'versions.txt')
seen = {}                                          # 编号 → (版本, 最后一次, 地址)
per_ip = {}
tally = {'at': -1e9, 'all': 0, 'ver': {}}
history = []                                       # [第几个 10 分钟, 总人数]
known = set()                                      # 真正发布过的版本，别的都归到「其他」
stats = {'at': -1e9, 'data': {}}


def forget(key):
    _, _, where = seen.pop(key)
    if where:
        per_ip[where] -= 1
        if per_ip[where] <= 0:
            del per_ip[where]


def count(now, fresh=False):
    # 人多时每次都重数一遍太费，两秒内用同一份
    if fresh or now - tally['at'] >= 2:
        for key in [key for key, row in seen.items() if now - row[1] > ALIVE]:
            forget(key)
        ver = {}
        for version, _, _ in seen.values():
            ver[version] = ver.get(version, 0) + 1
        tally.update(at=now, all=len(seen), ver=ver)
    return tally


def beat(key, version, where, now):
    new = key not in seen
    changed = new or seen[key][0] != version
    if new and (len(seen) >= MOST or where and per_ip.get(where, 0) >= PER_IP):
        return False
    if not new:
        forget(key)
    seen[key] = (version, now, where)
    if where:
        per_ip[where] = per_ip.get(where, 0) + 1
    return changed


def place(peer):
    # 转发机把来源都改成内网地址时，没法按地址限制，就不限
    ip = ipaddress.ip_address(peer.split('%')[0])
    ip = getattr(ip, 'ipv4_mapped', None) or ip
    if not ip.is_global:
        return ''
    text = str(ip) if ip.version == 4 else str(ipaddress.ip_network((ip, 64), strict=False))
    return hashlib.blake2b(text.encode(), key=SALT, digest_size=8).hexdigest()


def shown(row):
    # 版本号谁都能乱报，只列发布过的
    versions = {name: n for name, n in row['ver'].items() if name in known}
    return {'all': row['all'], 'versions': versions, 'other': row['all'] - sum(versions.values())}


def peaks(wall):
    # 30 天的每天只留当天最高，按北京时间分天；不然一天一高一低，看不出趋势
    today, cells = int((wall + 28800) // 86400), {}
    for slot, people in history:
        day = (slot * STEP + 28800) // 86400
        cells[day] = max(people, cells.get(day, 0))
    return {'from': (today - 29) * 86400 - 28800, 'step': 86400, 'n': [cells.get(day) for day in range(today - 29, today + 1)]}


def series(wall, span, step):
    # 一格里有几次记录就取平均，一次都没有的留空，图上断开
    first, cells = int(wall // step) - span // step + 1, {}
    for slot, people in history:
        cells.setdefault(slot * STEP // step, []).append(people)
    return {'from': first * step, 'step': step,
            'n': [round(sum(cells[i]) / len(cells[i])) if i in cells else None for i in range(first, first + span // step)]}


def overview(now, wall):
    if now - stats['at'] >= 30:
        stats.update(at=now, data={**shown(count(now)), 'day': series(wall, 86400, 600),
                                   'week': series(wall, 7 * 86400, 3600), 'month': peaks(wall)})
    return stats['data']


def remember(wall, people):
    slot = int(wall // STEP)
    if history and history[-1][0] >= slot:
        return
    history.append([slot, people])
    while history and history[0][0] * STEP < wall - KEEP:
        history.pop(0)
    with open(FILE, 'a', encoding='ascii') as out:
        out.write(f'{slot} {people}\n')


def restore(wall):
    try:
        with open(FILE, encoding='ascii') as rows:
            for row in rows:
                found = re.fullmatch(r'(\d{1,9}) (\d{1,7})\n', row)
                if found and wall - KEEP <= int(found[1]) * STEP <= wall and (not history or int(found[1]) > history[-1][0]):
                    history.append([int(found[1]), int(found[2])])
        # 开机时顺手把过期的去掉，先写好新的再换上去
        with open(FILE + '.new', 'w', encoding='ascii') as out:
            out.writelines(f'{slot} {people}\n' for slot, people in history)
        os.replace(FILE + '.new', FILE)
    except FileNotFoundError:
        pass
    try:
        with open(NAMES, encoding='ascii') as rows:
            known.update(name for name in rows.read().split() if VERSION.fullmatch(name))
    except FileNotFoundError:
        pass


API = f'https://api.github.com/repos/{REPO}/tags?per_page=100'
RAW = f'https://raw.githubusercontent.com/{REPO}/main/update.json'
# 国内连 GitHub 时通时不通：先要完整名单，直连不行走镜像；再不行就读最新版本号，镜像挨个试
LISTS = [API, 'https://gh-proxy.com/' + API]
LATEST = [RAW, *(host + RAW for host in ('https://g.blfrp.cn/', 'https://gh-proxy.com/', 'https://gh.acmsz.top/', 'https://github.chenc.dev/',
                                         'https://xsadwsd.kdns.fr/', 'https://gh.jjj.gv.uy/', 'https://ghp.keleyaa.com/', 'https://ghfast.top/')),
          *(f'https://{host}.jsdelivr.net/gh/{REPO}@main/update.json' for host in ('gcore', 'cdn', 'testingcf', 'fastly'))]


def read(url):
    # 镜像是别人的：只从里面认版本号，别的都不用
    ask = urllib.request.Request(url, headers={'User-Agent': 'online-count'})
    with urllib.request.urlopen(ask, timeout=10) as reply:
        data = json.loads(reply.read(2_000_000))
    names = [str(row.get('name')) for row in data] if isinstance(data, list) else [f"v{data.get('version')}"]
    # 标签 v101.1.6 就是 1.1.6
    return {found[1] for found in (re.fullmatch(r'v10(\d{1,4}\.\d{1,4}\.\d{1,4})', name) for name in names) if found}


def order(name):
    return [int(part) for part in name.split('.')]


def releases():
    for url in LISTS:
        try:
            found = read(url)
            if found:
                return found
        except Exception:
            pass
    got, newest = set(), max(map(order, known), default=[0])
    for url in LATEST:
        try:
            got |= read(url)
        except Exception:
            continue
        # 有的镜像给的是旧的，比已经认识的还旧就接着试下一个
        if got and max(map(order, got)) >= newest:
            break
    return got


async def keep_names():
    while True:
        try:
            found = await asyncio.to_thread(releases)
            if found - known:
                known.update(found)
                with open(NAMES, 'w', encoding='ascii') as out:
                    out.write('\n'.join(sorted(known)) + '\n')
        except Exception:
            pass
        await asyncio.sleep(1200)


async def keep_history():
    # 刚开机时大家还没报到，这时记下来会是个假的低谷
    await asyncio.sleep(ALIVE / 2)
    while True:
        try:
            remember(time.time(), count(time.monotonic(), True)['all'])
        except Exception:
            pass
        await asyncio.sleep(STEP - time.time() % STEP + 1)


def answer(method, path, body, peer):
    now, path = time.monotonic(), path.split('?')[0]
    if path == '/online/stats' and method == 'GET':
        return 200, overview(now, time.time())
    if path != '/online':
        return 404, {}
    if method == 'GET':
        return 200, shown(count(now))
    if method != 'POST':
        return 405, {}
    try:
        data = json.loads(body)
        key, version = data['id'], data['v']
        assert ID.fullmatch(key) and VERSION.fullmatch(version)
        version = '.'.join(version.split('.')[:3])
    except (ValueError, KeyError, TypeError, AssertionError):
        return 400, {}
    row = count(now, beat(key, version, place(peer), now) and len(seen) < 5000)
    return 200, {'all': row['all'], 'ver': row['ver'].get(version, 0)}


WORDS = {200: 'OK', 400: 'Bad Request', 404: 'Not Found', 405: 'Method Not Allowed'}


async def talk(reader, writer):
    head = (await reader.readuntil(b'\r\n\r\n')).decode('latin-1').split('\r\n')
    method, path, _ = head[0].split(' ', 2)
    size = next((int(line.split(':', 1)[1]) for line in head[1:] if line.lower().startswith('content-length:')), 0)
    body = await reader.readexactly(size) if 0 < size <= 300 else b''
    code, data = answer(method, path, body, writer.get_extra_info('peername')[0])
    text = json.dumps(data, separators=(',', ':')).encode()
    writer.write((f'HTTP/1.1 {code} {WORDS[code]}\r\nContent-Type: application/json\r\nContent-Length: {len(text)}\r\n'
                  'Access-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n').encode() + text)
    await writer.drain()


async def serve(reader, writer):
    # 连上来不说话的、乱发的，8 秒后断开
    try:
        await asyncio.wait_for(talk(reader, writer), 8)
    except Exception:
        pass
    finally:
        writer.close()


async def main():
    restore(time.time())
    jobs = [asyncio.create_task(keep_names()), asyncio.create_task(keep_history())]
    server = await asyncio.start_server(serve, None, PORT, limit=4096, backlog=512)
    async with server:
        await server.serve_forever()


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
