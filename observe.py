"""JST service-day observations. Only approved aggregate imports are supported."""
import json
import os
import time
import subprocess
from concurrent.futures import ThreadPoolExecutor, TimeoutError as ReadTimeout
from contextlib import nullcontext
import re
import sys
from datetime import datetime, timedelta
from pathlib import Path

from datetime import timezone

JST = timezone(timedelta(hours=9))

ROOT = Path("store")
SLOTS = {"10 19 * * *": "04:10", "20 23 * * *": "08:20",
         "20 3 * * *": "12:20", "20 8 * * *": "17:20",
         "20 12 * * *": "21:20", "30 16 * * *": "01:30"}


def now():
    return datetime.now(JST).replace(microsecond=0)


class ExpiredSchedule(ValueError):
    pass


def target(slot, at):
    hour, minute = map(int, slot.split(":"))
    scheduled = at.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if scheduled > at:
        scheduled -= timedelta(days=1)
    if at-scheduled >= timedelta(hours=3):
        raise ExpiredSchedule("Expired schedule")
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


def coverage(slot, schedule, events):
    phase = "night" if slot=="21:20" else "day"
    seen = {e["number"] for e in events if e["phase"]==phase}
    ok = {e["number"] for e in events if e["phase"]==phase and e["result"]=="ok"}
    return sorted((set(schedule) & seen)-ok), sorted(set(schedule)-seen)


REFILL = {"08:20", "12:20", "17:20"}


def slot_schedule(date, slot, schedule, events, at):
    if not schedule:
        raise ValueError("empty timetable")
    if slot not in REFILL:
        return schedule
    midnight=datetime.fromisoformat(date+"T00:00:00+09:00")
    eligible={}
    for num,train in schedule.items():
        if slot=="17:20" and train["departure"]<1040:
            continue
        seen=[e for e in events if e["phase"]=="day" and e["number"]==num]
        if len(seen)>=2 or any(e["result"]=="ok" for e in seen):
            continue
        ready=at
        if seen:
            ready=max(at,datetime.fromisoformat(seen[-1]["checked"])+timedelta(minutes=5))
        if ready+timedelta(minutes=4)<midnight+timedelta(minutes=train["departure"]):
            eligible[num]=train
    return eligible


def report(date, slot, schedule, events, state, *, full=None):
    failed, untouched = coverage(slot,schedule,events)
    total = len(schedule)
    count = total-len(failed)-len(untouched)
    summary = (f"{date} / {slot} JST / {state} — 今回の対象 {total} 本（取得 {count} 本）\n\n"
               f"- 失敗 {len(failed)} 本　{', '.join(map(str,failed))}\n"
               f"- 未試行 {len(untouched)} 本　{', '.join(map(str,untouched))}\n")
    full = schedule if full is None else full
    day_failed,day_untouched=coverage(slot,full,events)
    missing=sorted(set(full)-{e["number"] for e in events if e["result"]=="ok"})
    phase="前夜" if slot=="21:20" else "当日"
    summary+=f"\n{phase}の観測 {len(full)-len(day_failed)-len(day_untouched)}/{len(full)} 本"
    summary+=f"\n\n前夜・当日とも未取得 {len(missing)} 本　{', '.join(map(str,missing))}\n"
    print(summary)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf8") as f:
            print(summary,file=f)
    if os.getenv("GITHUB_OUTPUT") and (state!="complete" or not full or count!=total):
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf8") as f:
            print("incomplete=true",file=f)


class LayoutError(ValueError):
    """A train could not be validated on the public seat page."""


def collect(date, slot, schedule, events, provider, clock=now, sleep=time.sleep,
            *, checkpoint=None, budget=120*60):
    phase = "night" if slot=="21:20" else "day"
    if any(e["result"]=="restricted" for e in events):
        return "restricted"
    stop_at = clock()+timedelta(seconds=budget)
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
        # Pick the nearest departure among eligible trains, including due retries.
        earliest = min(deadline for _,deadline in queue)
        deadline=max(clock(),earliest)
        if last:
            deadline=max(deadline,last+timedelta(seconds=31))
        if deadline+timedelta(seconds=100)>stop_at:
            return "budget"
        selected=min((row for row in queue if row[1]<=deadline),
                     key=lambda row:schedule[row[0]]["departure"])
        queue.remove(selected)
        num=selected[0]
        train=schedule[num]
        departure=datetime.fromisoformat(date+"T00:00:00+09:00")+timedelta(minutes=train["departure"])
        if deadline+timedelta(minutes=4)>=departure:
            continue
        delay=(deadline-clock()).total_seconds()
        if delay>0:
            sleep(delay)
        at=clock()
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
        except (TimeoutError, ConnectionError, LayoutError):
            result="failed"
        last=clock()
        previous=next((e["total"] for e in reversed(events) if e["number"]==num and e["result"]=="ok"),None)
        events.append(dict(date=date,number=num,**train,phase=phase,slot=slot,checked=last.isoformat(),
                           source="seat",total=total,model={50:12000,64:10000}.get(total),
                           result=result,changed=total!=previous if previous and total else None))
        if checkpoint:
            checkpoint(events)
        print(date, num, result, "elapsed_s", int((last-at).total_seconds()), flush=True)
        if result=="restricted":
            return result
        failures=failures+1 if result!="ok" else 0
        if failures>=3:
            return "stopped"
        if result=="failed" and sum(e["phase"]==phase and e["number"]==num for e in events)==1:
            queue.append((num,last+timedelta(minutes=5)))
    if any(coverage(slot,schedule,events)):
        return "partial"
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
        result=subprocess.run(["node","seat.mjs",date,str(number)],capture_output=True,timeout=100,
                              env={**os.environ,"OBSERVE_AUTHORIZED":"1"})
    except subprocess.TimeoutExpired:
        print("stage: process deadline",flush=True)
        raise TimeoutError from None
    return parse_capacity(result)


class BrowserSession:
    """One anonymous browser per run. Only one train can be outstanding."""
    def __enter__(self):
        self.reader=ThreadPoolExecutor(max_workers=1)
        self.proc=None
        return self

    def close(self):
        proc=self.proc
        self.proc=None
        if proc:
            try:
                proc.stdin.close()
                proc.wait(timeout=5)
            except (OSError,subprocess.TimeoutExpired):
                proc.kill()
                proc.wait()
            finally:
                proc.stdout.close()

    def __exit__(self,*args):
        self.close()
        self.reader.shutdown()

    def __call__(self,date,number,phase):
        if not self.proc:
            try:
                self.proc=subprocess.Popen(["node","seat.mjs","--batch"],stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                    env={**os.environ,"OBSERVE_AUTHORIZED":"1"})
            except OSError:
                raise ConnectionError from None
        key={"date":date,"number":str(number)}
        print("observing",date,number,phase,flush=True)
        try:
            self.proc.stdin.write((json.dumps(key)+"\n").encode())
            self.proc.stdin.flush()
            line=self.reader.submit(self.proc.stdout.readline).result(timeout=100)
            row=json.loads(line)
            if not isinstance(row,dict) or any(row.get(k)!=v for k,v in key.items()):
                raise ValueError("unexpected train")
            timing=row.get("timing")
            if isinstance(timing,list) and len(timing)==2 and all(type(v) is int for v in timing):
                print("initial document connect_ms, response_start_ms:",*timing,flush=True)
            result=subprocess.CompletedProcess([],row.get("code"),str(row.get("total")).encode(),
                                               str(row.get("detail","")).encode())
        except (ReadTimeout,OSError,ValueError) as exc:
            self.close()
            print("browser worker failed:",type(exc).__name__,flush=True)
            raise ConnectionError from None
        if type(result.returncode) is not int or result.returncode not in (0,41,42,43):
            print("browser worker returned an invalid result",flush=True)
            self.close()
            raise ConnectionError
        if result.returncode==0 and (type(row.get("total")) is not int or row["total"] not in (50,64)):
            raise LayoutError("unexpected capacity")
        return parse_capacity(result)


def parse_capacity(result):
    if result.returncode:
        for diagnostic in getattr(result,"stderr",b"").splitlines():
            if re.fullmatch(rb"(open|entry|terms|consent|calendar|route|routeReload|routeVerify|originList|origin|destination|time|verify|searchReady|search|results|train|layout|table|trainChanged|carCount|capacity) (network_[A-Z_]{1,40}|timeout|invalid) [0-9]{1,6} (none|failed|response) [0-9]{1,3}", diagnostic.strip()):
                print("stage, reason, ms, last document, HTTP:",diagnostic.strip().decode("ascii"),flush=True)
                break
        else:
            print("No validated stage diagnostic; process exit",result.returncode,flush=True)
    if result.returncode==43:
        raise PermissionError
    if result.returncode==42:
        raise TimeoutError
    if result.returncode==41:
        raise LayoutError("unexpected ticketless layout")
    if result.returncode or result.stdout.strip() not in (b"50",b"64"):
        raise ValueError("unexpected ticketless layout")
    return int(result.stdout)


def publish_saved():
    data=json.loads((ROOT/"timetable.json").read_text())
    age=now()-datetime.fromisoformat(data["checked"])
    if not timedelta() <= age <= timedelta(days=14):
        raise ValueError("expired timetable")
    data["records"]={}
    write(Path("data.json"),merge(data,ROOT))


WAKEUPS = {"10,30,50 * * * *", "20 3,8,12,23 * * *"}


def current_slot(at):
    # Use the most recent scheduled start, including the previous evening.
    minute=at.hour*60+at.minute
    def age(slot):
        hh,mm=map(int,slot.split(":"))
        return (minute-hh*60-mm)%1440
    return min(SLOTS.values(),key=age)


def requested_slot(at=None):
    manual=os.getenv("MANUAL_SLOT","")
    cron=os.getenv("CRON","")
    if manual:
        if cron or manual not in SLOTS.values():
            raise ValueError("Invalid manual slot")
        return manual
    if cron in WAKEUPS:
        return current_slot(at or now())
    if cron in SLOTS:
        return SLOTS[cron]
    if cron and cron!="21 19 * * 3":
        raise ValueError("Unknown schedule")


def runner_type(root=Path("/sys/class/dmi/id")):
    # Only local public hardware labels; no metadata or network requests.
    try:
        vendor=(root/"sys_vendor").read_text().strip().lower()
    except OSError:
        return "unknown"
    if "amazon ec2" in vendor:
        return "aws"
    if "microsoft" in vendor:
        return "microsoft"
    return "unknown"


def gate():
    at=now()
    slot=os.getenv("PINNED_SLOT") or requested_slot(at)
    if slot not in SLOTS.values():
        raise ValueError("Missing or invalid slot")
    try:
        date=target(slot,at)
    except ExpiredSchedule:
        message=f"::warning::{slot} JST 期限外のためスキップ"
        skip=True
    else:
        path=ROOT/"daily"/(date+".json")
        if slot=="01:30":
            skip=(ROOT/"statistics"/(date+".json")).exists()
        else:
            skip=path.exists() and any(e["slot"]==slot for e in json.loads(path.read_text()))
        hh,mm=map(int,slot.split(":"))
        delay=(at.hour*60+at.minute-hh*60-mm)%1440
        message=f"{date} / {slot} JST / 判定時刻 {at.isoformat()} / 定刻から{delay}分 / "
        message+="履歴あり・重複実行をスキップ" if skip else "実行"
        if not skip and slot in REFILL:
            data=json.loads((ROOT/"timetable.json").read_text())
            if not timedelta() <= at-datetime.fromisoformat(data["checked"]) <= timedelta(days=14):
                raise ValueError("expired timetable")
            status=ROOT/"status.json"
            if status.exists() and json.loads(status.read_text())["state"]=="restricted":
                raise SystemExit("Paused after restriction")
            full=trains(data,date)
            events=json.loads(path.read_text()) if path.exists() else []
            if not slot_schedule(date,slot,full,events,at):
                skip=True
                message=f"{date} / {slot} JST / 補完対象なし。取得・保存・公開を省略"
                report(date,slot,{},events,"complete",full=full)
    defer=False
    if not skip and slot!="01:30" and os.getenv("PREFER_AWS")=="true":
        status=ROOT/"status.json"
        if status.exists() and json.loads(status.read_text())["state"]=="restricted":
            raise SystemExit("Paused after restriction")
        vendor=runner_type()
        # Unknown platforms retain normal behavior rather than guessing.
        defer=vendor=="microsoft"
        message+=f" / runner={vendor}"
        if defer:
            message+=" / 取得前に次の実行環境へ引き継ぎ"
    print(message)
    with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf8") as f:
        print(message,file=f)
    with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf8") as f:
        if defer:
            print(f"deferred={slot}",file=f)
        if skip or defer:
            print("skip=true",file=f)
        else:
            print(f"slot={slot}",file=f)
            if slot!="01:30":
                print("live=true",file=f)


def run():
    slot=requested_slot()
    timetable=ROOT/"timetable.json"
    if slot:
        at=now()
        try:
            date=target(slot,at)
        except ExpiredSchedule:
            message=f"{slot} JST の実行枠をスキップ。開始時刻 {at.isoformat()} は3時間の期限外です。取得・保存・公開は行いません。"
            print("::warning::"+message)
            if os.getenv("GITHUB_STEP_SUMMARY"):
                with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf8") as summary:
                    print(message,file=summary)
            return "expired"
        data=json.loads(timetable.read_text())
        data["records"]={}
        if len(data["calendar"])<30 or any(k not in ("weekday","holiday") for k in data["calendar"].values()):
            raise ValueError("invalid calendar")
        if now()-datetime.fromisoformat(data["checked"])>timedelta(days=14):
            raise ValueError("expired timetable")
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
            def save_progress(rows):
                write(Path("checkpoint")/(date+".json"),rows)
            full=trains(data,date)
            schedule=slot_schedule(date,slot,full,events,at)
            with BrowserSession() if live else nullcontext(lookup) as provider:
                state=collect(date,slot,schedule,events,provider,checkpoint=save_progress)
            report(date,slot,schedule,events,state,full=full)
            print("observation",state,aggregate(events),flush=True)
            write(path,events)
            if len(events)>before:
                write(status,dict(date=date,slot=slot,state=state,count=len(events)))
    else:
        from update import generate
        generate()
        data=json.loads(Path("data.json").read_text())
        write(timetable,{k:data[k] for k in ("table","calendar","checked")})
    write(Path("data.json"),merge(data,ROOT))


if __name__=="__main__":
    if sys.argv[1:]==["--gate"]:
        gate()
    elif sys.argv[1:]==["--saved-only"]:
        publish_saved()
    else:
        if run()=="expired":
            sys.exit(20)
