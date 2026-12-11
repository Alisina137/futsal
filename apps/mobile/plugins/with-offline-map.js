const {withDangerousMod}=require("expo/config-plugins");
const fs=require("node:fs");const path=require("node:path");const crypto=require("node:crypto");
module.exports=config=>withDangerousMod(config,["android",async config=>{
 const source=path.join(config.modRequest.projectRoot,"assets/maps/kabul.pmtiles");
 const catalog=JSON.parse(fs.readFileSync(path.join(config.modRequest.projectRoot,"assets/maps/catalog.json"),"utf8"));
 const data=fs.readFileSync(source);
 if(data.length!==catalog.bundled.bytes||data.subarray(0,8).toString("hex")!=="504d54696c657303"||crypto.createHash("md5").update(data).digest("hex")!==catalog.bundled.md5)throw Error("Bundled Kabul archive failed validation");
 const dest=path.join(config.modRequest.platformProjectRoot,"app/src/main/assets");fs.mkdirSync(dest,{recursive:true});fs.copyFileSync(source,path.join(dest,"kabul.pmtiles"));
 return config;
}]);
