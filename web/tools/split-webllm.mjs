import {readFileSync,writeFileSync,rmSync} from "node:fs";
const src=new URL("../dist/webllm.js",import.meta.url); const text=readFileSync(src,"utf8"); const size=900000; let n=0;
for(let i=0;i<text.length;i+=size){writeFileSync(new URL(`../dist/webllm-part-${n}.txt`,import.meta.url),text.slice(i,i+size));n++;}
writeFileSync(new URL("../dist/webllm-parts.txt",import.meta.url),String(n)); rmSync(src); console.log(`webllm parts: ${n}`);
