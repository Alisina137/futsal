import {Screen} from "../ui/Screen";import {AppText} from "../ui/AppText";import {useLocale} from "../../providers/LocaleProvider";
export function OfflineMapSettings(){const {t}=useLocale();return <Screen showHeader publicNav><AppText variant="bodyLarge" weight="bold">{t("offlineMaps.title")}</AppText><AppText muted>{t("offlineMaps.androidOnly")}</AppText></Screen>;}
