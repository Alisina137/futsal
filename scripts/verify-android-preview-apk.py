"""Validate actual signed APK; no credentials or native binaries are exposed in reports."""
import sys, pathlib, re, json, zipfile, hashlib
root=pathlib.Path(sys.argv[1]); sha=sys.argv[2]
old=root/"reference.apk"; new=root/"leaguekick-preview.apk"
def cert(name):
    txt=(root/name).read_text()
    return sorted(re.findall(r"Signer #\d+ certificate SHA-256 digest:\s*([0-9a-fA-F]+)",txt))
oldcert=cert("reference-certificate.txt"); newcert=cert("candidate-certificate.txt")
assert oldcert and oldcert==newcert, "Signing certificate mismatch"
bad=(root/"candidate-badging.txt").read_text()
pkg=re.search(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'",bad)
assert pkg and pkg[1]=="com.leaguekick.app" and pkg[3]=="1.1.0", "Application identity or version mismatch"
code=int(pkg[2])
previous=json.loads((root/"previous-builds.json").read_text())
codes=[int(x["appBuildVersion"]) for x in previous if str(x.get("appBuildVersion","")).isdigit()]
assert code>max([2,*codes]), "Non-increasing Android versionCode"
assert "targetSdkVersion:'36'" in bad or any(int(v)>=36 for v in re.findall(r"targetSdkVersion:'(\d+)'",bad))
manifest=(root/"candidate-manifest.txt").read_text()
resources=(root/"candidate-resources.txt").read_text()
assert "https://u.expo.dev/dd58e582-f44c-499d-b0a4-6ddeef88ba6c" in manifest, "Wrong update project URL"
assert "UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY" in manifest and "expo-channel-name" in manifest and "preview" in manifest, "Preview header missing"
assert "EXPO_RUNTIME_VERSION" in manifest and "expo_runtime_version" in resources and "1.1.0" in resources, "Runtime metadata missing"
assert "ACCESS_FINE_LOCATION" in manifest and "ACCESS_COARSE_LOCATION" in manifest
def libraries(z):
    return {x for x in z.namelist() if x.startswith("lib/") and x.endswith(".so")}
with zipfile.ZipFile(old) as a, zipfile.ZipFile(new) as b:
    libs=libraries(b); abis=sorted({x.split("/")[1] for x in libs})
    assert abis==["arm64-v8a"], f"Unexpected ABI coverage: {abis}"
    assert {x for x in libraries(a) if x.startswith("lib/arm64-v8a/")}<=libs, "Missing previously shipped ARM64 native libraries"
    expected=pathlib.Path("apps/mobile/assets/maps/kabul.pmtiles").read_bytes()
    assert b.read("assets/kabul.pmtiles")==expected, "Bundled map missing or changed"
    assert "assets/index.android.bundle" in b.namelist(), "Embedded Android bundle missing"
    assert not any(x.endswith((".jks",".keystore","credentials.json")) for x in b.namelist()), "Unexpected credential artifact"
    native_bytes=sum(x.compress_size for x in b.infolist() if x.filename in libs)
    old_native_bytes=sum(x.compress_size for x in a.infolist() if x.filename in libraries(a))
assert new.stat().st_size<old.stat().st_size, "ARM64 optimization did not reduce APK size"
evidence={"commit":sha,"applicationId":pkg[1],"versionName":pkg[3],"versionCode":code,"runtime":"1.1.0","channel":"preview","abi":abis,"signingCertificateSha256":newcert[0],"sizeBytes":new.stat().st_size,"baselineBytes":old.stat().st_size,"nativeLibraryBytes":native_bytes,"baselineNativeLibraryBytes":old_native_bytes,"sha256":hashlib.sha256(new.read_bytes()).hexdigest(),"physicalDeviceVerified":False}
(root/"android-preview-evidence.json").write_text(json.dumps(evidence,indent=2)+"\n")
print(json.dumps(evidence,indent=2))
