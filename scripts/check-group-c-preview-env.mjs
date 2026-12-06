const actual=process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/,"");
if(actual!=="https://futsal-api-u8qu.onrender.com")throw Error("Preview environment must use the verified Futsal Render API.");
console.log("Preview API environment verified.");
