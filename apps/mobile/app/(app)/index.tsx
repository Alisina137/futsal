import { Redirect } from "expo-router";
import { Platform } from "react-native";
export default function AppIndex(){return <Redirect href={Platform.OS==="web"?"/dashboard":"/home"}/>;}
