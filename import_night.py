"""One-night aggregate import. No access to the source website."""
import json
import os
from datetime import datetime, timedelta

from observe import ROOT, aggregate, now, publish_saved, target, trains, write

date = "2027-01-02"
slot = "21:20"
path = ROOT / "daily" / (date + ".json")
saved = json.loads(path.read_text())
events = saved[:6]
schedule = trains(json.loads((ROOT / "timetable.json").read_text()), date)
if [e["number"] for e in events] != [2,4,6,2,4,6] or any(e["result"]!="failed" for e in events):
    raise ValueError("unexpected baseline")
if json.loads((ROOT / "status.json").read_text())["state"]=="restricted":
    raise ValueError("paused")
failures = 0
for number, stamp, result, total in json.loads(os.environ["ROWS"]):
    checked = datetime.fromisoformat(stamp)
    if (type(number) is not int or number not in schedule or target(slot,checked)!=date
            or checked>now() or checked.utcoffset()!=timedelta(hours=9)
            or checked-datetime.fromisoformat(events[-1]["checked"])<timedelta(seconds=30)):
        raise ValueError("invalid train or time")
    if result not in ("ok","failed","restricted") or failures>=3 or events[-1]["result"]=="restricted":
        raise ValueError("invalid observation sequence")
    seen = [e for e in events if e["number"]==number]
    if len(seen)>=2 or (seen and (seen[0]["result"]!="failed" or
            checked-datetime.fromisoformat(seen[0]["checked"])<timedelta(minutes=5))):
        raise ValueError("duplicate or early retry")
    if result=="ok":
        if type(total) is not int or total not in (50,64):
            raise ValueError("unrecognized capacity")
        failures=0
    else:
        if total is not None:
            raise ValueError("invalid failure")
        failures+=1
    events.append(dict(date=date,number=number,**schedule[number],phase="night",slot=slot,
                       checked=stamp,source="seat",total=total,model={50:12000,64:10000}.get(total),
                       result=result,changed=None))
if events[:len(saved)]!=saved or len(events)<=len(saved):
    raise ValueError("not a strict extension")
state = ("restricted" if events[-1]["result"]=="restricted" else
         "stopped" if failures>=3 else "complete" if aggregate(events)["trains"]==len(schedule) else "partial")
write(path,events)
write(ROOT/"status.json",dict(date=date,slot=slot,state=state,count=len(events)))
publish_saved()
print("verified", aggregate(events))
