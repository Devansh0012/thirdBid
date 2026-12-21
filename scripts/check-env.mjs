import { createJiti } from "jiti";

const { environmentChecks }=await createJiti(import.meta.url).import("../src/server/env.ts");
const {rules}=environmentChecks(process.env);
for(const [name,ok] of Object.entries(rules)) {
  console.log(ok?"PASS":"FAIL",name);
  if(!ok) process.exitCode=1;
}
