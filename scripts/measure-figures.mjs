// Measures each figure's painted bounds (strokes included, viewBox units) for FIGURE_EXTENT in
// artifacts/fight-club/src/components/arena/animal-figure.tsx. Needs `pnpm dev`; every non-GET
// request is aborted. Run: node scripts/measure-figures.mjs. Output: JSON, px = [x, y, w, h].
import { chromium } from "playwright-core";
const names=["Lion","Grizzly bear","Saltwater crocodile","Gorilla","Hippopotamus","Great white shark","Rhinoceros","Tiger","Polar bear","African bush elephant","Orca","Komodo dragon"];
const b=await chromium.launch({channel:"chrome"});
const ctx=await b.newContext({viewport:{width:1280,height:900},serviceWorkers:"block"});
await ctx.route("**/*",r=>r.request().method()==="GET"||r.request().method()==="HEAD"?r.continue():r.abort());
const page=await ctx.newPage();
const out=[];
for(let k=0;k<names.length;k+=2){
 await page.goto("http://localhost:5173/");
 await page.getByTestId("slot-a").waitFor();
 await page.waitForFunction(()=>document.querySelectorAll("[data-testid^=tile-]").length>0);
 const slug=n=>n.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
 await page.getByTestId("slot-a").click();
 await page.getByTestId("tile-"+slug(names[k])).click();
 await page.getByTestId("slot-b").click();
 await page.getByTestId("tile-"+slug(names[k+1])).click();
 await page.getByTestId("button-terrain-land").click();
 await page.getByTestId("button-start").click();
 await page.getByTestId("stage-vs").waitFor();
 for(const side of ["red","blue"]){
  const name=names[k+(side==="red"?0:1)];
  const r=await page.evaluate(async(side)=>{
   const svg=document.querySelector(`[data-testid=vs-figure-${side}] svg`);
   const g=svg.querySelector("g");
   const bb=g.getBBox();
   const clone=svg.cloneNode(true);
   clone.querySelector("g").removeAttribute("transform");
   clone.setAttribute("viewBox","-40 -40 320 220");clone.setAttribute("width",1280);clone.setAttribute("height",880);
   clone.setAttribute("xmlns","http://www.w3.org/2000/svg");
   clone.querySelectorAll("*").forEach(e=>e.removeAttribute("class"));
   const img=new Image();img.src="data:image/svg+xml;utf8,"+encodeURIComponent(new XMLSerializer().serializeToString(clone));
   await img.decode();
   const c=document.createElement("canvas");c.width=1280;c.height=880;const x=c.getContext("2d");x.drawImage(img,0,0);
   const d=x.getImageData(0,0,1280,880).data;let x0=1e9,y0=1e9,x1=-1,y1=-1;
   for(let y=0;y<880;y++)for(let xx=0;xx<1280;xx++){if(d[(y*1280+xx)*4+3]>20){if(xx<x0)x0=xx;if(xx>x1)x1=xx;if(y<y0)y0=y;if(y>y1)y1=y;}}
   const s=4;
   return {bb:[bb.x,bb.y,bb.width,bb.height],px:[x0/s-40,y0/s-40,(x1+1-x0)/s,(y1+1-y0)/s]};
  },side);
  out.push({name,...r});
 }
}
console.log(JSON.stringify(out));
await b.close();
