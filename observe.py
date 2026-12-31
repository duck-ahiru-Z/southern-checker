"""JST service-day observations. Only approved aggregate imports are supported."""
import json
import os
import time
import subprocess
from datetime import datetime, timedelta
from pathlib import Path

from update import JST, generate

ROOT = Path("store")
SLOTS = {"10 19 * * *": "04:10", "20 23 * * *": "08:20",
         "20 3 * * *": "12:20", "20 8 * * *": "17:20",
         "20 12 * * *": "21:20", "30 16 * * *": "01:30"}


def now():
    return datetime.now(JST).replace(microsecond=0)


def target(slot, at):
    if slot.startswith("extra-"):
        if at.date().isoformat() != "2026-12-31" or at.hour >= 17:
            raise ValueError("Outside one-time operating window")
        return {"extra-today":"2026-12-31", "extra-tomorrow":"2027-01-01"}[slot]
    hour, minute = map(int, slot.split(":"))
    scheduled = at.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if scheduled > at:
        scheduled -= timedelta(days=1)
    if at-scheduled >= timedelta(hours=3):
        raise ValueError("Expired schedule")
    delta = {"21:20": 1, "01:30": -1}.get(slot, 0)
    return (scheduled.date()+timedelta(days=delta)).isoformat()


def write(path, value):
    path.parent.mkdir(exist_ok=True, parents=True)
    text = json.dumps(value, separators=(",", ":"), sort_keys=True)+"\n"
    if not path.exists() or path.read_text()!=text:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(text, encoding="utf8")
        tmp.replace(path)


def trains(data, date):
    kind = data["calendar"][date]
    return {r["number"]: dict(direction=d, kind=kind, p=r["p"],
                               departure=next(t for t in r["times"] if t is not None))
            for d in ("up","down") for r in data["table"][d][kind]}


def collect(date, slot, schedule, events, provider, clock=now, sleep=time.sleep):
    phase = "night" if slot in ("21:20","extra-tomorrow") else "day"
    if any(e["result"]=="restricted" for e in events):
        return "restricted"
    queue = []
    for num, train in sorted(schedule.items(), key=lambda pair:pair[1]["departure"]):
        seen = [e for e in events if e["number"]==num and e["phase"]==phase]
        if any(e["result"]=="ok" for e in seen) or len(seen)>=2:
            continue
        deadline = datetime.fromisoformat(seen[-1]["checked"])+timedelta(minutes=5) if seen else clock()
        queue.append((num, deadline))
    failures = 0
    last = max((datetime.fromisoformat(e["checked"]) for e in events),default=None)
    while queue:
        queue.sort(key=lambda x:x[1])
        num, deadline = queue.pop(0)
        if last:
            deadline=max(deadline,last+timedelta(seconds=30))
        delay=(deadline-clock()).total_seconds()
        if delay>0:
            sleep(delay)
        at=clock()
        train=schedule[num]
        departure=datetime.fromisoformat(date+"T00:00:00+09:00")+timedelta(minutes=train["departure"])
        if at+timedelta(minutes=4)>=departure or (slot=="17:20" and train["departure"]<1040):
            continue
        try:
            if target(slot,at)!=date:
                return "expired"
        except ValueError:
            return "expired"
        total=None
        try:
            total=provider(date,num,phase)
            if type(total) is not int or total not in (50,64):
                raise ValueError("unexpected first car capacity")
            result="ok"
        except PermissionError:
            result="restricted"
        except (TimeoutError, ConnectionError):
            result="failed"
        last=clock()
        previous=next((e["total"] for e in reversed(events) if e["number"]==num and e["result"]=="ok"),None)
        events.append(dict(date=date,number=num,**train,phase=phase,slot=slot,checked=last.isoformat(),
                           source="seat",total=total,model={50:12000,64:10000}.get(total),
                           result=result,changed=total!=previous if previous and total else None))
        print(date, num, result, flush=True)
        if result=="restricted":
            return result
        failures=failures+1 if result!="ok" else 0
        if failures>=3:
            return "stopped"
        if slot!="extra-today" and result=="failed" and sum(e["phase"]==phase and e["number"]==num for e in events)==1:
            queue.append((num,last+timedelta(minutes=5)))
    return "complete"


def aggregate(events):
    ok=[e for e in events if e["result"]=="ok"]
    pairs=[e for e in ok if e["changed"] is not None]
    marked=[e for e in ok if e["p"]]
    latest={e["number"]:e for e in ok}
    return dict(attempts=len(events),success=len(ok),trains=len(latest),
                changes=sum(e["changed"] for e in pairs),pairs=len(pairs),
                marked=len(marked),matches=sum(e["model"]==12000 for e in marked),
                estimatedPremium=sum(e["model"]==12000 for e in latest.values()))


def merge(data, root):
    data["statistics"]={}
    for date in data["calendar"]:
        summary=root/"statistics"/(date+".json")
        if summary.exists():
            data["statistics"][date]=json.loads(summary.read_text())
        path=root/"daily"/(date+".json")
        if not path.exists():
            continue
        schedule=trains(data,date)
        for e in json.loads(path.read_text()):
            n=e["number"]
            if e["date"]!=date or any(e[k]!=v for k,v in schedule[n].items()):
                raise ValueError("schedule changed")
            if e["result"]!="ok":
                continue
            if e["model"]!={50:12000,64:10000}[e["total"]] or e["source"]!="seat":
                raise ValueError("invalid observation")
            if datetime.fromisoformat(e["checked"])>now():
                raise ValueError("future timestamp")
            item={k:e[k] for k in ("source","checked","model")}
            rows=data["records"].setdefault(f"{date}/{n}",[])
            if item not in rows:
                rows.append(item)
    return data


def public_capacity(date, number, phase):
    try:
        result=subprocess.run(["node","seat.mjs",date,str(number)],capture_output=True,timeout=70,
                              env={**os.environ,"OBSERVE_AUTHORIZED":"1"})
    except subprocess.TimeoutExpired:
        raise TimeoutError from None
    if getattr(result, "stderr", b"").strip() in (b"open",b"calendar",b"stations",b"search",b"layout"):
        print("stage:",result.stderr.strip().decode("ascii"),flush=True)
    if result.returncode==43:
        raise PermissionError
    if result.returncode==42:
        raise TimeoutError
    if result.returncode or result.stdout.strip() not in (b"50",b"64"):
        raise ValueError("unexpected ticketless layout")
    return int(result.stdout)


def run():
    cron=os.getenv("CRON","")
    slot=SLOTS.get(cron) or os.getenv("EXTRA")
    timetable=ROOT/"timetable.json"
    if slot:
        data=json.loads(timetable.read_text())
        data["records"]={}
        if len(data["calendar"])<30 or any(k not in ("weekday","holiday") for k in data["calendar"].values()):
            raise ValueError("invalid calendar")
        if now()-datetime.fromisoformat(data["checked"])>timedelta(days=14):
            raise ValueError("expired timetable")
        date=target(slot,now())
        if slot=="extra-tomorrow":
            prior=json.loads((ROOT/"status.json").read_text())
            if prior["state"]!="complete" or prior["date"]!="2026-12-31":
                raise ValueError("prior scan incomplete")
            time.sleep(31)
        path=ROOT/"daily"/(date+".json")
        events=json.loads(path.read_text()) if path.exists() else []
        if slot=="01:30":
            if events:
                write(ROOT/"statistics"/(date+".json"),aggregate(events))
        else:
            # Ticketless access requires explicit opt-in.
            status=ROOT/"status.json"
            if status.exists() and json.loads(status.read_text())["state"]=="restricted":
                raise SystemExit("Paused after restriction")
            feed=ROOT/"imports"/(date+("-night.json" if slot=="21:20" else "-day.json"))
            live=os.getenv("SEAT_PROVIDER")=="ticketless"
            if not live and not feed.exists():
                raise SystemExit("No approved aggregate feed")
            values={} if live else json.loads(feed.read_text())
            def lookup(_,number,phase):
                if str(number) not in values:
                    raise TimeoutError
                return values[str(number)]
            before=len(events)
            state=collect(date,slot,trains(data,date),events,public_capacity if live else lookup)
            write(path,events)
            if len(events)>before:
                write(status,dict(date=date,slot=slot,state=state,count=len(events)))
            print(date,state,aggregate(events),flush=True)
    else:
        generate()
        data=json.loads(Path("data.json").read_text())
        write(timetable,{k:data[k] for k in ("table","calendar","checked")})
    write(Path("data.json"),merge(data,ROOT))


if __name__=="__main__":
    run()
