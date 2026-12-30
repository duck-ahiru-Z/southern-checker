import json
from pathlib import Path
import pytest
import update


def test_failure(tmp_path,monkeypatch):
    monkeypatch.chdir(tmp_path)
    Path("data.json").write_text("old")
    with pytest.raises(OSError):
        update.generate(lambda d: (_ for _ in ()).throw(OSError()))
    assert Path("data.json").read_text()=="old"


def test_calendar():
    cal=json.loads(Path("calendar.json").read_text())
    for i in range(1,5):
        day=f'2027-01-0{i}'
        d=update.datetime.fromisoformat(day).date()
        assert cal.get(day,"holiday" if d in update.holidays.Japan() or d.weekday()>4 else "weekday")==("holiday" if i<4 else "weekday")


def test_records(tmp_path,monkeypatch):
    monkeypatch.chdir(tmp_path)
    now=update.datetime.now(update.JST)
    day=now.date().isoformat()
    Path("daily").mkdir()
    rows=[dict(number=2,source="seat",checked=now.isoformat(),total=n) for n in (50,64,50)]
    Path("daily",day+".json").write_text(json.dumps(rows))
    assert [x["model"] for x in update.records(now,{day:1})[day+"/2"]]==[12000,10000]
