"""Create bounding-box regional map archives from verified OSM vector data."""
import json, pathlib, re, shutil, subprocess, sys, hashlib
root=pathlib.Path(sys.argv[1]); assets=pathlib.Path(sys.argv[2]); out=root/"downloads";out.mkdir(exist_ok=True)
data=json.loads((root/"provinces.json").read_text())
assert len(data["features"])==34, "Expected all 34 Afghan ADM1 regions"
def coords(g):
    if isinstance(g,list):
        if len(g)>=2 and isinstance(g[0],(int,float)) and isinstance(g[1],(int,float)):yield g[:2]
        else:
            for x in g:yield from coords(x)
def entry(id,name,bounds,path):
    with path.open("rb") as f: assert f.read(8)==b"PMTiles\x03"
    return {"id":id,"name":name,"bounds":bounds,"bytes":path.stat().st_size,"md5":hashlib.md5(path.read_bytes()).hexdigest(),"file":path.name}
catalog=[]
for feature in data["features"]:
    name=feature["properties"]["shapeName"]
    id=re.sub(r"[^a-z0-9]+","-",name.lower()).strip("-")
    assert id and id not in {r["id"] for r in catalog}
    points=list(coords(feature["geometry"]["coordinates"]))
    bounds=[min(p[0] for p in points),min(p[1] for p in points),max(p[0] for p in points),max(p[1] for p in points)]
    p=out/(id+".pmtiles")
    subprocess.run([str(root/"pmtiles"),"extract",str(root/"afghanistan.pmtiles"),str(p),"--bbox="+",".join(map(str,bounds)),"--maxzoom=14"],check=True)
    subprocess.run([str(root/"pmtiles"),"verify",str(p)],check=True)
    catalog.append(entry(id,name,bounds,p))
p=out/"afghanistan.pmtiles";shutil.copyfile(root/"afghanistan.pmtiles",p)
catalog.append(entry("afghanistan","All Afghanistan",[60.5,29.3,75.2,38.6],p))
(assets/"catalog.json").write_text(json.dumps({"version":1,"source":"BBBike Shortbread / OpenStreetMap contributors (ODbL); region bounds geoBoundaries gbOpen (CC BY 4.0)","bundled":entry("kabul-city","Kabul city",[68.92,34.36,69.45,34.78],assets/"kabul.pmtiles"),"regions":sorted(catalog,key=lambda r:r["name"])},indent=2)+"\n")
