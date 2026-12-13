import {Platform,Share} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import {teamGrowthApi} from "./api";
/** Never expose an authenticated attachment through a public URL or cache. */
export async function savePrivateAnnouncementAttachment(token:string,teamId:string,id:string,stillAuthorized:()=>boolean=()=>true){
 const {attachment}=await teamGrowthApi.downloadAnnouncementAttachment(token,teamId,id);
 if(!stillAuthorized())return false;
 const filename=attachment.filename.replace(/[\\/\x00-\x1f\x7f]/g,"_");
 if(Platform.OS==="android"){
  const permission=await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if(!permission.granted||!stillAuthorized())return false;
  const target=await FileSystem.StorageAccessFramework.createFileAsync(permission.directoryUri,filename.replace(/\.[^.]+$/,""),attachment.mimeType);
  if(!stillAuthorized())return false;
  await FileSystem.StorageAccessFramework.writeAsStringAsync(target,attachment.contentBase64,{encoding:FileSystem.EncodingType.Base64});return true;
 }
 if(Platform.OS==="web"){
  if(!stillAuthorized())return false;
  const bytes=Uint8Array.from(atob(attachment.contentBase64),c=>c.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:attachment.mimeType}));
  try{const a=document.createElement("a");a.href=url;a.download=filename;a.click();}finally{URL.revokeObjectURL(url);}return true;
 }
 if(!FileSystem.cacheDirectory)throw Error("File saving is unavailable.");
 const target=FileSystem.cacheDirectory+"team-attachment-"+Date.now()+"-"+filename;
 await FileSystem.writeAsStringAsync(target,attachment.contentBase64,{encoding:FileSystem.EncodingType.Base64});
 try{if(!stillAuthorized())return false;await Share.share({url:target});return true;}finally{await FileSystem.deleteAsync(target,{idempotent:true}).catch(()=>{});}
}
