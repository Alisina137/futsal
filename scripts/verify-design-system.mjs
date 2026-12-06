import assert from "node:assert/strict";
import {colors,layout,typography,touchTarget} from "../packages/design-tokens/src/index.ts";
function luminance(hex){const c=hex.slice(1).match(/.{2}/g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];}
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
for(const surface of [colors.surface,colors.background,colors.surfaceMuted])assert.ok(contrast(colors.textMuted,surface)>=4.5);
assert.ok(contrast(colors.onPrimary,colors.primary)>=4.5);assert.ok(contrast(colors.controlBorder,colors.surface)>=3);
assert.ok(typography.size.caption>=12&&typography.size.body>=15&&touchTarget>=48);
assert.ok(layout.compactPadding<layout.pagePadding&&layout.pagePadding<layout.widePadding);
console.log("Phase 14 design token contrast, typography and layout metrics passed.");
