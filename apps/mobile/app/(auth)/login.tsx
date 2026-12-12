import {useSmartBackGuard,useBackInterceptor} from "../../src/hooks/useSmartBackGuard";
import {webLoginDestination} from "../../src/lib/web-platform-access";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, spacing,touchTarget } from "@leaguekick/design-tokens";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import {loginDestination} from "../../src/lib/login-destination";
import {staffFirstLoginSchema} from "@leaguekick/contracts";
import { ApiRequestError,authApi } from "../../src/lib/api";
import { AuthHero } from "../../src/components/auth/AuthHero";
import { Button } from "../../src/components/ui/Button";
import { AppText } from "../../src/components/ui/AppText";
import { Card } from "../../src/components/ui/Card";
import { Screen } from "../../src/components/ui/Screen";
import { TextField } from "../../src/components/ui/TextField";
import { useAuth } from "../../src/providers/AuthProvider";
import { useLocale } from "../../src/providers/LocaleProvider";

export default function LoginScreen(){
  const {t,isRTL}=useLocale();
  const {signIn}=useAuth();
  const params=useLocalSearchParams<{reset?:string;next?:string}>();
  const destination=loginDestination(params.next,process.env.EXPO_PUBLIC_ADMIN_MODE==="true",Platform.OS!=="web");
  const web=Platform.OS==="web";
  const adminPortal=destination==="/admin";
  const identifierRef=useRef<TextInput>(null);
  const passwordRef=useRef<TextInput>(null);
  const [identifier,setIdentifier]=useState("");
  const [password,setPassword]=useState("");
  const [invalidIdentifier,setInvalidIdentifier]=useState(false);
  const [invalidPassword,setInvalidPassword]=useState(false);
  const [formError,setFormError]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [setup,setSetup]=useState(false),[newUsername,setNewUsername]=useState(""),[newPassword,setNewPassword]=useState(""),[confirmPassword,setConfirmPassword]=useState("");
  const [changed,setChanged]=useState(false);
  const lock=useRef(false);

  function clearErrors(){
    setInvalidIdentifier(false);
    setInvalidPassword(false);
    setFormError(null);
  }

  async function submit(){
    if(lock.current)return;
    const missingIdentifier=!identifier.trim();
    const missingPassword=!password;
    if(missingIdentifier||missingPassword){
      setInvalidIdentifier(missingIdentifier);
      setInvalidPassword(missingPassword);
      setFormError(t("auth.invalidCredentials"));
      requestAnimationFrame(()=>{
        if(missingIdentifier) identifierRef.current?.focus();
        else passwordRef.current?.focus();
      });
      return;
    }

    lock.current=true;setBusy(true);
    clearErrors();
    try{
      const session=await signIn({identifier:identifier.trim(),password});
      if(web)router.replace(webLoginDestination(params.next,session.user.roles));
      else router.replace(destination);
    }catch(cause){
      if(!web&&cause instanceof ApiRequestError&&cause.code==="STAFF_FIRST_LOGIN_REQUIRED"){
        setSetup(true);setChanged(false);setNewUsername("");setNewPassword("");setConfirmPassword("");
      }else if(cause instanceof ApiRequestError&&cause.code==="STAFF_CREDENTIALS_EXPIRED"){
        setFormError(t("phase86.expired"));
      }else if(cause instanceof ApiRequestError&&(
        cause.code==="INVALID_CREDENTIALS"||
        cause.code==="VALIDATION_ERROR"
      )){
        setInvalidIdentifier(true);
        setInvalidPassword(true);
        setFormError(t("auth.invalidCredentials"));
        requestAnimationFrame(()=>identifierRef.current?.focus());
      }else if(cause instanceof ApiRequestError&&cause.code==="PLATFORM_ROLE_DENIED"){
        setFormError(t(web?"phase76.webDenied":"auth.mobilePlatformDenied"));
      }else if(cause instanceof ApiRequestError&&cause.code==="SESSION_PLATFORM_MISMATCH"){
        setFormError(t(web?"phase76.webSessionInvalid":"auth.mobileSessionInvalid"));
      }else{
        setFormError(t("auth.genericError"));
      }
    }finally{
      lock.current=false;setBusy(false);
    }
  }
  function cancelSetup(){setSetup(false);setPassword("");setNewUsername("");setNewPassword("");setConfirmPassword("");clearErrors();}
  async function completeSetup(){
    if(web||lock.current)return;
    const parsed=staffFirstLoginSchema.safeParse({clientPlatform:"MOBILE",temporaryUsername:identifier.trim(),temporaryPassword:password,username:newUsername.trim(),password:newPassword,confirmPassword});
    if(!parsed.success){setFormError(t("phase86.invalidNew"));return;}
    lock.current=true;setBusy(true);setFormError(null);
    try{
      await authApi.completeStaffFirstLogin(parsed.data);
      setIdentifier(parsed.data.username);cancelSetup();setChanged(true);
    }catch(e){
      if(e instanceof ApiRequestError&&e.code==="USERNAME_ALREADY_EXISTS")setFormError(t("phase86.usernameTaken"));
      else if(e instanceof ApiRequestError&&e.code==="STAFF_CREDENTIALS_EXPIRED"){cancelSetup();setFormError(t("phase86.expired"));}
      else if(e instanceof ApiRequestError&&e.code==="INVALID_CREDENTIALS"){cancelSetup();setFormError(t("auth.invalidCredentials"));}
      else setFormError(t("phase86.setupError"));
    }finally{lock.current=false;setBusy(false);}
  }
  useSmartBackGuard(setup&&!!(newUsername||newPassword||confirmPassword),busy);
  useBackInterceptor(40,()=>{if(!setup)return false;cancelSetup();return true;});
  if(setup&&!web)return <Screen style={styles.screen}><AuthHero/><Card style={styles.formCard}>
    <AppText variant="title" weight="bold">{t("phase86.firstLogin")}</AppText><AppText muted>{t("phase86.firstLoginBody")}</AppText>
    <TextField testID="phase86-new-username" label={t("phase86.newUsername")} value={newUsername} onChangeText={setNewUsername} autoCapitalize="none" autoCorrect={false} forceLtr maxLength={12} editable={!busy}/>
    <TextField testID="phase86-new-password" label={t("phase86.newPassword")} value={newPassword} onChangeText={setNewPassword} secureTextEntry editable={!busy}/>
    <TextField testID="phase86-confirm-password" label={t("phase86.confirmPassword")} value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry editable={!busy}/>
    {formError?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{formError}</AppText>:null}
    <Button testID="phase86-complete" label={t("phase86.complete")} loading={busy} onPress={()=>void completeSetup()}/>
    <Button label={t("phase85.cancel")} variant="secondary" disabled={busy} onPress={cancelSetup}/>
  </Card></Screen>;

  return <Screen style={styles.screen}>
    <AuthHero/>

    <Card style={styles.formCard}>
      {web&&!adminPortal?<View style={{gap:spacing.xs}}><AppText accessibilityRole="header" variant="title" weight="bold">{t("phase76.management")}</AppText><AppText muted>{t("phase76.webSubtitle")}</AppText></View>:adminPortal?<View style={[styles.adminPortalBanner,{flexDirection:isRTL?"row-reverse":"row"}]}>
        <View style={styles.adminPortalIcon}><Ionicons name="shield-checkmark-outline" size={24} color={colors.primary}/></View>
        <View style={{flex:1,gap:2}}>
          <AppText accessibilityRole="header" variant="title" weight="bold">{t("phase7.admin.title")}</AppText>
          <AppText muted>{t("phase7.admin.subtitle")}</AppText>
        </View>
      </View>:<View style={{gap:spacing.xs}}>
        <AppText accessibilityRole="header" variant="title" weight="bold">{t("auth.welcomeBack")}</AppText>
        <AppText muted>{t("auth.loginSubtitle")}</AppText>
      </View>}

      {changed?<AppText accessibilityRole="alert" style={{color:colors.success}}>{t("phase86.changed")}</AppText>:null}
      {params.reset==="success"?<View accessibilityLiveRegion="polite" style={styles.successBox}>
        <Ionicons name="checkmark-circle-outline" size={19} color={colors.success}/>
        <AppText variant="caption" style={{flex:1,color:colors.success}}>{t("auth.resetSuccess")}</AppText>
      </View>:null}

      <TextField
        ref={identifierRef}
        label={t("auth.identifier")}
        placeholder={t("auth.placeholderIdentifier")}
        invalid={invalidIdentifier}
        value={identifier}
        onChangeText={(value)=>{setIdentifier(value);clearErrors();}}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        returnKeyType="next"
        onSubmitEditing={()=>passwordRef.current?.focus()}
        forceLtr
      />

      <TextField
        ref={passwordRef}
        label={t("auth.password")}
        placeholder={t("auth.placeholderPassword")}
        invalid={invalidPassword}
        value={password}
        onChangeText={(value)=>{setPassword(value);clearErrors();}}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
        returnKeyType="done"
        onSubmitEditing={()=>void submit()}
        secureTextEntry
      />

      <Pressable
        accessibilityRole="button"
        onPress={()=>router.push("/forgot-password")}
        style={({pressed})=>[styles.forgotLink,pressed&&styles.pressed]}
      >
        <AppText weight="semibold" style={{color:colors.primary}}>{t("auth.forgotPassword")}</AppText>
      </Pressable>

      {formError?<View accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.errorBox}>
        <Ionicons name="alert-circle-outline" size={19} color={colors.danger}/>
        <AppText variant="caption" style={{flex:1,color:colors.danger}}>{formError}</AppText>
      </View>:null}

      <Button
        label={t("auth.login")}
        onPress={()=>void submit()}
        loading={busy}
        icon={<Ionicons name="log-in-outline" size={20} color="#FFFFFF"/>}
      />

      <View style={styles.securityRow}>
        <Ionicons name="shield-checkmark-outline" size={18} color={colors.success}/>
        <AppText variant="caption" muted style={{flex:1}}>{t("settings.sessionProtected")}</AppText>
      </View>
    </Card>

    {web?<Button variant="secondary" label={t("phase76.deletion")} onPress={()=>router.push("/account-deletion")}/>:!adminPortal?<View style={[styles.switchRow,{flexDirection:isRTL?"row-reverse":"row"}]}>
      <AppText muted>{t("auth.noAccount")}</AppText>
      <Pressable accessibilityRole="button" onPress={()=>router.replace("/register")}>
        <AppText weight="bold" style={{color:colors.primary}}>{t("auth.createAccount")}</AppText>
      </Pressable>
    </View>:null}
  </Screen>;
}

const styles=StyleSheet.create({
  screen:{paddingTop:spacing.md,gap:spacing.lg,justifyContent:"center"},
  formCard:{
    padding:spacing.lg,
    gap:spacing.md,
    borderRadius:radius.lg,
    borderColor:"#D6E2F0",
    shadowColor:"#0F172A",
    shadowOpacity:0.08,
    shadowRadius:18,
    shadowOffset:{width:0,height:8},
    elevation:4,
  },
  adminPortalBanner:{flexDirection:"row",alignItems:"center",gap:spacing.md,padding:spacing.md,borderRadius:radius.md,backgroundColor:colors.primarySoft,borderWidth:1,borderColor:"#B9CEF8"},
  adminPortalIcon:{width:46,height:46,borderRadius:14,alignItems:"center",justifyContent:"center",backgroundColor:"#FFFFFF"},
  forgotLink:{alignSelf:"flex-end",minHeight:touchTarget,justifyContent:"center",paddingVertical:2},
  pressed:{opacity:0.7},
  successBox:{flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.sm,borderRadius:radius.md,backgroundColor:"#F0FBF4",borderWidth:1,borderColor:"#B7E2C4"},
  errorBox:{flexDirection:"row",alignItems:"center",gap:spacing.sm,padding:spacing.sm,borderRadius:radius.md,backgroundColor:"#FFF4F2",borderWidth:1,borderColor:"#F5C5C1"},
  securityRow:{flexDirection:"row",alignItems:"center",gap:spacing.sm,paddingTop:spacing.xs},
  switchRow:{justifyContent:"center",alignItems:"center",flexWrap:"wrap",gap:spacing.sm,paddingBottom:spacing.sm},
});
