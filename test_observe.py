from datetime import datetime,timedelta
import json
from pathlib import Path
import pytest
from observe import JST, SLOTS, collect, target, aggregate, write


class Clock:
    def __init__(self,s):
        self.at=datetime.fromisoformat(s).replace(tzinfo=JST)

    def __call__(self):
        return self.at

    def wait(self,seconds):
        assert seconds>=0
        self.at+=timedelta(seconds=seconds)


DATE="2027-01-01"
TRAINS={i:dict(direction="down" if i%2 else "up",kind="holiday",p=i==1,departure=1200)
        for i in range(1,69)}


def test_slots_and_delay():
    assert len(SLOTS)==6
    assert target("21:20",Clock("2027-01-01T00:05")())==DATE
    assert target("01:30",Clock("2027-01-02T02:00")())==DATE
    with pytest.raises(ValueError):
        target("04:10",Clock("2027-01-01T08:20")())


def test_expired_schedule_skips_before_io(tmp_path,monkeypatch):
    import observe
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CRON","20 3 * * *")
    monkeypatch.setenv("GITHUB_STEP_SUMMARY","summary.md")
    monkeypatch.setattr(observe,"now",Clock("2026-12-31T20:16:43"))
    assert observe.run()=="expired"
    assert "12:20 JST" in Path("summary.md").read_text(encoding="utf8")
    assert not Path("data.json").exists() and not observe.ROOT.exists()
    assert target("12:20",Clock("2026-12-31T15:19:59")())=="2026-12-31"
    with pytest.raises(observe.ExpiredSchedule):
        target("12:20",Clock("2026-12-31T15:20:00")())


@pytest.mark.parametrize("kind",["weekday","holiday"])
def test_two_rounds(kind):
    events=[]
    trains={n:dict(v,kind=kind) for n,v in TRAINS.items()}
    for slot,stamp,value in [("21:20","2026-12-31T21:20",50),("04:10","2027-01-01T04:10",64)]:
        clock=Clock(stamp)
        assert collect(DATE,slot,trains,events,lambda *_:value,clock,clock.wait)=="complete"
        collect(DATE,slot,trains,events,lambda *_:pytest.fail(),clock,clock.wait)
    assert len(events)==136
    assert all(datetime.fromisoformat(b["checked"])-datetime.fromisoformat(a["checked"])>=timedelta(seconds=30) for a,b in zip(events,events[1:]))
    assert events[0]["total"]==50 and events[-1]["changed"]
    assert aggregate(events)==dict(attempts=136,success=136,trains=68,changes=68,pairs=68,marked=2,matches=1,estimatedPremium=0)


def test_retry():
    clock=Clock("2027-01-01T08:20")
    events=[]
    def fail(*args):
        raise TimeoutError
    for _ in range(2):
        collect(DATE,"08:20",{1:TRAINS[1]},events,fail,clock,clock.wait)
    assert len(events)==2
    assert clock().minute==25


def test_retry_before_late_trains():
    clock=Clock("2027-01-01T04:10")
    calls=[]
    def provider(date,num,phase):
        calls.append((num,clock()))
        if len(calls)==1:
            raise TimeoutError
        return 50
    schedule={n:dict(t,departure=300+10*n) for n,t in TRAINS.items()}
    assert collect(DATE,"04:10",schedule,[],provider,clock,clock.wait)=="complete"
    assert calls[10][0]==1
    assert timedelta(minutes=5)<=calls[10][1]-calls[0][1]<timedelta(minutes=6)
    assert len(calls)==69


def test_budget_and_resume():
    clock=Clock("2027-01-01T04:10")
    events=[]
    provider=lambda *_:64
    assert collect(DATE,"04:10",TRAINS,events,provider,clock,clock.wait,budget=100)=="budget"
    assert len(events)==1
    assert collect(DATE,"04:10",TRAINS,events,provider,clock,clock.wait)=="complete"
    assert len(events)==68


def test_last_good_checkpoint(tmp_path):
    path=tmp_path/"checkpoint.json"
    clock=Clock("2027-01-01T04:10")
    with pytest.raises(ValueError):
        collect(DATE,"04:10",TRAINS,[],lambda _,n,phase:50 if n==1 else 0,
                clock,clock.wait,checkpoint=lambda rows:write(path,rows))
    assert [r["number"] for r in json.loads(path.read_text())]==[1]


@pytest.mark.parametrize("exc,count",[(TimeoutError,3),(PermissionError,1)])
def test_halt(exc,count):
    clock=Clock("2027-01-01T12:20")
    events=[]
    def fail(*args):
        raise exc
    collect(DATE,"12:20",TRAINS,events,fail,clock,clock.wait)
    assert len(events)==count


def test_invalid_and_persistence(tmp_path):
    clock=Clock("2027-01-01T17:20")
    events=[]
    trains={1:TRAINS[1],2:dict(TRAINS[2],departure=1000)}
    collect(DATE,"17:20",trains,events,lambda *_:50,clock,clock.wait)
    assert len(events)==1
    path=tmp_path/"daily"/(DATE+".json")
    write(path,events)
    before=path.stat().st_mtime_ns
    write(path,events)
    assert before==path.stat().st_mtime_ns
    with pytest.raises(ValueError):
        collect(DATE,"17:20",TRAINS,events,lambda *_:49,clock,clock.wait)
    assert len(json.loads(path.read_text()))==1


def test_pipeline(monkeypatch,tmp_path):
    import observe
    monkeypatch.chdir(tmp_path)
    local=Clock("2027-01-01T04:12")
    monkeypatch.setattr(observe,"now",local)
    monkeypatch.setenv("CRON","10 19 * * *")
    row=dict(number=1,p=True,times=[1200])
    data=dict(checked=local().isoformat(),calendar={str(local().date()+timedelta(i)):"holiday" for i in range(31)},
              table={"up":{"holiday":[]},"down":{"holiday":[row]}})
    write(observe.ROOT/"timetable.json",data)
    write(observe.ROOT/"imports"/(DATE+"-day.json"),{"1":50})
    real=observe.collect
    monkeypatch.setattr(observe,"collect",lambda *args,**kw:real(*args,clock=local,sleep=local.wait,**kw))
    observe.run()
    result=Path("data.json")
    previous=result.read_bytes()
    observe.run()
    assert result.read_bytes()==previous
    assert json.loads(previous)["records"][DATE+"/1"][0]["model"]==12000
    monkeypatch.setenv("CRON","30 16 * * *")
    local.at=Clock("2027-01-02T01:31")()
    observe.run()
    assert json.loads(result.read_bytes())["statistics"][DATE]["matches"]==1
    assert len(json.loads((observe.ROOT/"daily"/(DATE+".json")).read_bytes()))==1
    files={p:p.read_bytes() for p in observe.ROOT.rglob("*.json")}
    observe.publish_saved()
    assert json.loads(result.read_bytes())["records"][DATE+"/1"][0]["model"]==12000
    assert all(p.read_bytes()==raw for p,raw in files.items())
    local.wait(15*86400)
    with pytest.raises(ValueError):
        observe.publish_saved()


def test_ticketless_exit_codes(monkeypatch):
    import observe
    from types import SimpleNamespace
    for code, error in [(43,PermissionError),(42,TimeoutError),(41,ValueError)]:
        monkeypatch.setattr(observe.subprocess,"run",lambda *a,**kw:SimpleNamespace(returncode=code))
        with pytest.raises(error):
            observe.public_capacity(DATE,1,"day")
    monkeypatch.setattr(observe.subprocess,"run",lambda *a,**kw:SimpleNamespace(returncode=0,stdout=b"50\n"))
    assert observe.public_capacity(DATE,1,"day")==50


def test_missing_departed_and_failed_are_reported(tmp_path,monkeypatch):
    import observe
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GITHUB_OUTPUT","output")
    monkeypatch.setenv("GITHUB_STEP_SUMMARY","summary")
    clock=Clock("2027-01-01T04:10")
    schedule={n:dict(TRAINS[n],departure=240) for n in range(1,5)}
    def row(n,phase,result):
        return dict(number=n,phase=phase,result=result,checked=clock().isoformat())
    events=[row(1,"night","ok"),row(2,"day","failed"),row(3,"day","failed"),
            row(3,"day","ok"),row(4,"day","ok")]
    state=collect(DATE,"04:10",schedule,events,lambda *_:pytest.fail(),clock,clock.wait)
    assert state=="partial"
    assert observe.coverage("04:10",schedule,events)==([2],[1])
    observe.report(DATE,"04:10",schedule,events,state)
    assert "2/4" in Path("summary").read_text(encoding="utf8")
    assert Path("output").read_text().strip()=="incomplete=true"


def test_slow_full_day_without_extra_requests():
    clock=Clock("2027-01-01T04:10")
    events=[]
    def slow(*args):
        clock.wait(55)
        return 50
    assert collect(DATE,"04:10",TRAINS,events,slow,clock,clock.wait)=="complete"
    assert len(events)==68 and clock().hour==5


@pytest.mark.parametrize("stamp,expected",[
    ("00:05","21:20"),("01:30","01:30"),("04:09","01:30"),
    ("04:10","04:10"),("04:58","04:10"),("07:02","04:10"),
    ("08:20","08:20"),("09:18","08:20"),("09:48","08:20"),
    ("12:20","12:20"),("17:20","17:20"),("20:15","17:20"),("21:20","21:20")
])
def test_actual_start_selects_slot(monkeypatch,stamp,expected):
    import observe
    workflow=Path(".github/workflows/check.yml").read_text(encoding="utf8")
    for key in observe.WAKEUPS:
        assert f"cron: '{key}'" in workflow
        monkeypatch.setenv("CRON",key)
        assert observe.requested_slot(Clock(DATE+"T"+stamp)())==expected


def test_gate_after_midnight(tmp_path,monkeypatch):
    import observe
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CRON","10,30,50 * * * *")
    monkeypatch.setenv("GITHUB_OUTPUT","output")
    monkeypatch.setenv("GITHUB_STEP_SUMMARY","summary")
    monkeypatch.setattr(observe,"now",Clock("2027-01-01T00:05"))
    def check(expected):
        Path("output").write_text("")
        observe.gate()
        assert Path("output").read_text().strip()==expected
    path=observe.ROOT/"daily"/(DATE+".json")
    write(path,[dict(slot="extra-tomorrow")])
    check("slot=21:20\nlive=true")
    write(path,[dict(slot="21:20",result="failed")])
    check("skip=true")
    monkeypatch.setenv("CRON","20 12 * * *")
    check("skip=true")
    monkeypatch.setenv("CRON","")
    monkeypatch.setenv("MANUAL_SLOT","21:20")
    check("skip=true")
    path.unlink()
    monkeypatch.setattr(observe,"now",Clock("2027-01-01T00:20"))
    check("skip=true")
    monkeypatch.setenv("MANUAL_SLOT","bad")
    with pytest.raises(ValueError):
        observe.gate()


def test_bad_layout_keeps_valid_results_and_stops_after_three():
    from observe import LayoutError
    clock=Clock("2027-01-01T04:10")
    events=[]
    def provider(date,n,phase):
        if n in (1,3):
            return 50
        raise LayoutError
    assert collect(DATE,"04:10",TRAINS,events,provider,clock,clock.wait)=="stopped"
    assert [e["number"] for e in events]==[1,2,3,4,5,6]
    assert [e["model"] for e in events]==[12000,None,12000,None,None,None]
    assert all(e["result"]=="failed" and e["total"] is None for e in events if not e["model"])


def test_only_safe_diagnostic_from_stderr(monkeypatch,capsys):
    import observe
    from types import SimpleNamespace
    result=SimpleNamespace(returncode=42,stderr=b"private warning\nresults timeout 40001 response 200\nprivate details")
    monkeypatch.setattr(observe.subprocess,"run",lambda *a,**kw:result)
    with pytest.raises(TimeoutError):
        observe.public_capacity(DATE,1,"night")
    out=capsys.readouterr().out
    assert "results timeout" in out and "private" not in out


def test_browser_session_reuses_worker_and_checks_identity(tmp_path,monkeypatch):
    from observe import BrowserSession
    monkeypatch.chdir(tmp_path)
    Path("seat.mjs").write_text("""
import {createInterface} from "node:readline";
let index=0;
for await(const line of createInterface({input:process.stdin})){
 const row=JSON.parse(line);
 const code=[0,42,0,43][index++];
 if(row.number==="5") row.number="1";
 console.log(JSON.stringify({...row,code,total:index===1?50:64}));
}
""",encoding="utf8")
    with BrowserSession() as browser:
        assert browser(DATE,1,"night")==50
        proc=browser.proc
        with pytest.raises(TimeoutError):
            browser(DATE,2,"night")
        assert browser(DATE,3,"night")==64
        assert browser.proc is proc
        with pytest.raises(PermissionError):
            browser(DATE,4,"night")
    assert proc.poll() is not None
    with BrowserSession() as browser:
        with pytest.raises(ConnectionError):
            browser(DATE,5,"night")
        assert browser.proc is None


def test_realistic_interrupted_run_preserves_known_totals(tmp_path,monkeypatch):
    import observe
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CRON","10 19 * * *")
    monkeypatch.setenv("SEAT_PROVIDER","ticketless")
    monkeypatch.setenv("GITHUB_OUTPUT","output")
    clock=Clock(DATE+"T04:10")
    monkeypatch.setattr(observe,"now",clock)
    schedule=[dict(number=n,p=False,times=[1000+n]) for n in range(1,6)]
    data=dict(checked=clock().isoformat(),calendar={str(clock().date()+timedelta(i)):"holiday" for i in range(31)},
              table={"up":{"holiday":[]},"down":{"holiday":schedule}})
    write(observe.ROOT/"timetable.json",data)
    real=observe.collect
    monkeypatch.setattr(observe,"collect",lambda *a,**kw:real(*a,clock=clock,sleep=clock.wait,**kw))
    def provider(self,date,n,phase):
        if n==1:
            return 64
        raise ConnectionError
    monkeypatch.setattr(observe.BrowserSession,"__call__",provider)
    observe.run()
    assert json.loads((observe.ROOT/"status.json").read_text())["state"]=="stopped"
    assert len(json.loads((observe.ROOT/"daily"/(DATE+".json")).read_text()))==4
    assert list(json.loads(Path("data.json").read_text())["records"])==[DATE+"/1"]
    assert "incomplete=true" in Path("output").read_text()

@pytest.mark.parametrize("stamp",["17:20","18:57"])
def test_evening_no_work_skips_before_setup(tmp_path,monkeypatch,stamp):
    import observe
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GITHUB_OUTPUT","output")
    monkeypatch.setenv("GITHUB_STEP_SUMMARY","summary")
    monkeypatch.setenv("MANUAL_SLOT","17:20")
    monkeypatch.delenv("CRON",raising=False)
    clock=Clock(DATE+"T"+stamp)
    monkeypatch.setattr(observe,"now",clock)
    rows=[dict(number=n,p=False,times=[t]) for n,t in enumerate([360,700,1200],1)]
    write(observe.ROOT/"timetable.json",dict(checked=clock().isoformat(),calendar={DATE:"holiday"},
          table={"up":{"holiday":[]},"down":{"holiday":rows}}))
    events=[dict(number=2,slot="08:20",phase="day",result="failed",checked=clock().isoformat()),
            dict(number=3,slot="12:20",phase="day",result="ok",checked=clock().isoformat())]
    write(observe.ROOT/"daily"/(DATE+".json"),events)
    observe.gate()
    assert Path("output").read_text().strip()=="skip=true"
    assert "補完対象なし" in Path("summary").read_text(encoding="utf8")


@pytest.mark.parametrize("ok",[True,False])
def test_refill_scope_and_real_failure(tmp_path,monkeypatch,ok):
    import observe
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GITHUB_OUTPUT","output")
    clock=Clock(DATE+"T17:20")
    full={1:dict(TRAINS[1],departure=500),2:TRAINS[2],3:TRAINS[3]}
    events=[dict(number=3,phase="day",result="failed",checked=clock().isoformat())]*2
    scoped=observe.slot_schedule(DATE,"17:20",full,events,clock())
    assert list(scoped)==[2]
    def provider(*args):
        if ok:
            return 50
        raise TimeoutError
    state=collect(DATE,"17:20",scoped,events,provider,clock,clock.wait)
    observe.report(DATE,"17:20",scoped,events,state,full=full)
    assert state==("complete" if ok else "partial")
    assert Path("output").exists()!=ok


@pytest.mark.parametrize("vendor,expected",[
    ("Amazon EC2","aws"), ("Microsoft Corporation","microsoft"),
    ("unrecognized","unknown"), (None,"unknown")])
def test_runner_type(tmp_path,vendor,expected):
    import observe
    if vendor:
        (tmp_path/"sys_vendor").write_text(vendor)
    assert observe.runner_type(tmp_path)==expected


def test_placement_before_contact_only(tmp_path,monkeypatch):
    import observe
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GITHUB_OUTPUT","output")
    monkeypatch.setenv("GITHUB_STEP_SUMMARY","summary")
    monkeypatch.setenv("PREFER_AWS","true")
    monkeypatch.setenv("MANUAL_SLOT","21:20")
    monkeypatch.delenv("CRON",raising=False)
    monkeypatch.setattr(observe,"now",Clock("2026-12-31T21:25"))
    def check(expected):
        Path("output").write_text("")
        observe.gate()
        assert Path("output").read_text().splitlines()==expected
    monkeypatch.setattr(observe,"runner_type",lambda:"microsoft")
    check(["deferred=21:20","skip=true"])
    monkeypatch.setenv("PINNED_SLOT","21:20")
    monkeypatch.setattr(observe,"runner_type",lambda:"aws")
    check(["slot=21:20","live=true"])
    monkeypatch.setattr(observe,"runner_type",lambda:"microsoft")
    write(observe.ROOT/"status.json",dict(state="restricted"))
    with pytest.raises(SystemExit):
        observe.gate()
    (observe.ROOT/"status.json").unlink()
    monkeypatch.setenv("PREFER_AWS","false")
    check(["slot=21:20","live=true"])
    monkeypatch.setenv("PREFER_AWS","true")
    write(observe.ROOT/"daily"/(DATE+".json"),[dict(slot="21:20",result="failed")])
    check(["skip=true"])
    monkeypatch.setattr(observe,"now",Clock("2027-01-01T00:21"))
    check(["skip=true"])
