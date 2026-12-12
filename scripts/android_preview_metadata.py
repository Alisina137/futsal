"""Resolve Expo metadata from the compiled APK, not from app.json or build logs."""
import re

def runtime_metadata(manifest, resources):
    # aapt xmltree renders the manifest's resource reference as @0x7f...
    nodes=re.split(r"(?m)^\s*E: ",manifest)
    entries=[node for node in nodes if node.startswith("meta-data ") and re.search(r'android:name[^\n]*"expo\.modules\.updates\.EXPO_RUNTIME_VERSION"',node)]
    assert len(entries)==1, "Missing or duplicated Expo runtime manifest metadata"
    value=re.search(r'(?m)^\s*A: android:value[^=\n]*=(.*)$',entries[0])
    assert value, "Missing runtime value"
    raw=value[1].strip()
    literal=re.match(r'^"([^"]+)"',raw)
    if literal:
        assert literal[1]=="1.1.0", f"Unexpected literal runtime: {literal[1]}"
        return literal[1]
    ref=re.match(r"@(?:0x)?([0-9a-fA-F]{8})\b",raw)
    assert ref, f"Unrecognized runtime value: {raw}"
    # aapt dump --values resources prints actual resolved strings after each
    # resource declaration. Match the precise referenced ID and resource name;
    # do not accept unrelated occurrences of the expected version elsewhere.
    blocks=re.split(r"(?m)^\s*resource (?=0x[0-9a-fA-F]+\s)",resources)
    matching=[block for block in blocks if re.match(r"0x"+ref[1]+r"\s+[^\n]*:string/expo_runtime_version(?:\b|:)",block,re.I)]
    assert matching, f"Runtime resource 0x{ref[1]} not found"
    values=[]
    for block in matching:
        values.extend(re.findall(r'(?m)^\s*\(string(?:8|16)?\)\s*"([^"]*)"\s*$',block))
    assert values and set(values)=={"1.1.0"}, f"Unexpected or absent runtime resource values: {values!r}"
    return values[0]
