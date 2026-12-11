# Venue discovery safety update

- Most Followed Venues uses actual API order/counts, compact rank/crest rows and separate details/reservation actions, no fabricated rankings or ratings.
- The previous native device location probe mounted react-native-maps without a configured Android Google Maps key. This is a credible native-crash path; no phone crash logs were available to prove the cause.
- Existing runtime has no expo-location. Native probe is removed from both discovery paths. Android/iOS use saved or explicitly entered coordinates; web retains foreground browser GPS. Native live GPS requires separately approved native module/configuration and a compatible new APK. No native runtime or dependency changes in this update.
- Results load before an optional map, WebView render-process errors fall back to list. No location is fabricated or silently persisted. Real device acceptance is required.
