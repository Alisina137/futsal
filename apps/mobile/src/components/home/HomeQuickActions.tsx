import AsyncStorage from "@react-native-async-storage/async-storage";
import {colors,spacing,typography} from "@leaguekick/design-tokens";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useState} from "react";
import {View} from "react-native";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {groupCText} from "../../lib/group-c-text";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";

export const homeGuideKey=(userId:string)=>"futsal.home-guide.v1:"+userId;
export function HomeQuickActions(){
 const {session}=useAuth(),{language,t,isRTL}=useLocale();
 const userId=session?.user.id;
 const copy=groupCText[language];
 const quickLabelStyle={fontSize:typography.size.body-1,lineHeight:typography.lineHeight.body-1};
 const [show,setShow]=useState(false);
 useFocusEffect(useCallback(()=>{
   let active=true;setShow(false);
   if(userId)void AsyncStorage.getItem(homeGuideKey(userId)).then(value=>{if(active)setShow(value!=="done");}).catch(()=>undefined);
   return()=>{active=false;};
 },[userId]));
 if(!session||!userId||session.user.roles.includes("PLATFORM_ADMIN"))return null;
 return <Card style={{marginHorizontal:spacing.md,gap:spacing.sm}} testID="home-quick-actions">
   {show?<View style={{gap:spacing.sm}}>
     <AppText accessibilityRole="header" weight="bold">{copy.guide}</AppText>
     <AppText variant="caption" muted>{copy.guideBody}</AppText>
     <Button variant="ghost" label={copy.dismiss} onPress={()=>{setShow(false);void AsyncStorage.setItem(homeGuideKey(userId),"done").catch(()=>undefined);}}/>
   </View>:null}
   <View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.sm}}>
     <Button labelStyle={quickLabelStyle} style={{flexGrow:1,flexBasis:140}} label={copy.book} onPress={()=>router.push("/venues")}/>
     <Button labelStyle={quickLabelStyle} style={{flexGrow:1,flexBasis:140}} variant="secondary" label={t("booking.myBookings")} onPress={()=>router.push("/bookings")}/>
     <Button labelStyle={quickLabelStyle} style={{flexGrow:1,flexBasis:140}} variant="secondary" label={copy.search} onPress={()=>router.push("/search" as never)}/>
     <Button labelStyle={quickLabelStyle} style={{flexGrow:1,flexBasis:140}} variant="secondary" label={copy.tonight} onPress={()=>router.push({pathname:"/venues",params:{quick:"tonight",searchNonce:String(Date.now())}})}/>
   </View>
 </Card>;
}
