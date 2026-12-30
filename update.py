import json, re, hashlib, sys, unicodedata, urllib.request
from pathlib import Path
from datetime import datetime, timedelta, timezone
import holidays
import pymupdf

JST = timezone(timedelta(hours=9))
HASH = dict(up="3467b0b54ba59daedba612451cfb5e7d6a5f656b4cb1a434bdf2b24395f7e682",
            down="4fc9adad63124de294c417abaf714d72e1247b7863bed6e3020b35078dc28dd4")
URL = "https://www.nankai.co.jp/lib/traffic/express/sazan/pdf/sazan_{}.pdf"


def parse(raw, direction):
    with pymupdf.open(stream=raw, filetype="pdf") as pdf:
        lines = unicodedata.normalize("NFKC", pdf[0].get_text()).splitlines()
    rows = []
    for i, line in enumerate(lines):
        match = re.fullmatch(r"サザン *(\d+)号", line)
        if not match:
            continue
        times = []
        for s in lines[i+2:i+14]:
            if s == "‐‐‐‐":
                times.append(None)
                continue
            if not re.fullmatch(r"(?:[0-9]|[01]\d|2[0-4]):[0-5]\d", s):
                raise ValueError(s)
            h, m = map(int, s.split(":"))
            times.append(h*60+m)
        valid = [v for v in times if v is not None]
        if len(times)!=12 or len(valid)<10 or sorted(valid)!=valid or valid[-1]-valid[0]>100:
            raise ValueError(times)
        rows.append(dict(number=int(match[1]), times=times, p=lines[i-1]=="P"))
    start = 2 if direction=="up" else 1
    if [r["number"] for r in rows]!=list(range(start,69,2))*2 or any(r["p"] for r in rows[:34]) or sum(r["p"] for r in rows)!=12:
        raise ValueError("列車番号・P印の変更を確認してください")
    return dict(weekday=rows[:34], holiday=rows[34:])


def fetch(direction):
    with urllib.request.urlopen(URL.format(direction), timeout=25) as response:
        if response.url != URL.format(direction):
            raise ValueError("redirect")
        return response.read(2_000_000)


def generate(source=fetch, verified=None):
    now = (verified or datetime.now(JST)).replace(microsecond=0)
    table = {}
    for direction, digest in HASH.items():
        raw = source(direction)
        table[direction] = parse(raw, direction)
        if hashlib.sha256(raw).hexdigest()!=digest:
            raise ValueError(f"{direction} PDF変更。改正日と全行を再確認してください")
    special = json.loads(Path("calendar.json").read_text())
    jp = holidays.Japan()
    calendar = {}
    for delta in range(-31,32):
        day = now.date()+timedelta(days=delta)
        key = day.isoformat()
        if (day.month, day.day) in [(12,30),(12,31),(1,1),(1,2),(1,3)] and key not in special:
            continue
        calendar[key] = special.get(key, "holiday" if day.weekday()>=5 or day in jp else "weekday")
    data = dict(table=table, calendar=calendar, checked=now.isoformat(), records=records(now,calendar))
    tmp = Path("data.tmp")
    tmp.write_text(json.dumps(data,separators=(",",":")),encoding="utf8")
    tmp.replace("data.json")


def records(now, calendar):
    # Approved provider exports only aggregate evidence. No seat-level inputs.
    out = {}
    for path in Path("daily").glob("*.json"):
        if path.stem not in calendar:
            continue
        for r in json.loads(path.read_text(encoding="utf8")):
            stamp = datetime.fromisoformat(r["checked"])
            if stamp>now or r["source"] not in ["actual","seat","operation","forecast"] or r["number"] not in range(1,69):
                raise ValueError(path)
            model = {50:12000,64:10000}.get(r.get("total")) if r["source"]=="seat" else r["model"]
            if model not in (10000,12000):
                raise ValueError(path)
            key = f'{path.stem}/{r["number"]}'
            item = dict(source=r["source"],model=model,checked=stamp.astimezone(JST).isoformat())
            if item not in out.setdefault(key,[]):
                out[key].append(item)
    return out


if __name__=="__main__":
    if "--local" in sys.argv:
        oldest=min(Path(d+".pdf").stat().st_mtime for d in HASH)
        generate(lambda d: Path(d+".pdf").read_bytes(),datetime.fromtimestamp(oldest,JST))
    else:
        generate()

