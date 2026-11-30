"""One file for every team-logo cache: data/logos.json = {"era": ..., "clubs": ..., "site": ...}.

  era    NFL team names of their time plus other leagues' teams (was data/team-logos.json; scripts/build_team_logos.py)
  clubs  MLB and NBA clubs and which club each player played for (was data/sports-team-logos.json; scripts/build_sports_team_logos.py)
  site   logos and colors for the team collection pages and Jermaine Dye's team filter (was data/site-team-logos.json; edited by hand)

The parts keep the shape of the old files. Names stay apart by part, so the NFL's "Pittsburgh Pirates" (Steelers) and the
MLB's don't collide. A build script reads and writes only its own part.
"""
import json, os

PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "logos.json")
HELP = ("All team logos in one file (one fetch for the site). era = past NFL names and other leagues (scripts/build_team_logos.py), "
        "clubs = MLB and NBA clubs and each player's clubs (scripts/build_sports_team_logos.py), site = team collection pages and "
        "Jermaine Dye's filter (edited by hand). Each part keeps the shape of the file it replaced.")


def load():
    return json.load(open(PATH, encoding="utf-8")) if os.path.exists(PATH) else {}


def load_part(name, default):
    return load().get(name) or default


def save_part(name, data, sort_keys=False):
    whole = load()
    whole["_help"] = HELP
    whole[name] = json.loads(json.dumps(data, sort_keys=sort_keys))
    json.dump({k: whole[k] for k in ["_help", "era", "clubs", "site"] if k in whole}, open(PATH, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
