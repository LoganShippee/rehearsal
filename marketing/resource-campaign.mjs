// Run with node marketing/resource-campaign.mjs after compiling reels-compose.swift as in reels.md.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const here = fileURLToPath(new URL('.',import.meta.url));
const { webkit } = createRequire(path.join(here,'../tools/ui-tests/package.json'))('playwright');
const site = path.resolve(here,'../site');
const out = path.join(here,'resources');
const reels = path.join(here,'reels/resources');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'rehearsal-posts-'));
for(const d of [out+'/pins',reels]) fs.mkdirSync(d,{recursive:true});
const browser = await webkit.launch();
const page = await browser.newPage({viewport:{width:1000,height:1500}});
await page.route('https://**', r=>r.abort());
await page.goto(pathToFileURL(site+'/music-theory-worksheets.html').href);
const sheets = await page.locator('.pdf-card').evaluateAll(cards=>cards.map(c=>[
  c.querySelector('h3').innerText,c.querySelector('img').getAttribute('src').split('/').pop().slice(0,-4)
]));
const items = [
 ['Beginning band pack','flute-fingering-chart','teacher-bundles','11 pages · Band charts and rhythm reading'],
 ['Choir starter pack','curwen-hand-signs-poster','teacher-bundles','12 pages · Hand signs and sight-singing'],
 ['Music theory pack','treble-clef-notes-worksheet','teacher-bundles','18 pages · Note reading through review'],
 ...['Flute','Clarinet','Alto sax','Trumpet'].map(name=>{
   const id=name.toLowerCase().replace(' ','-')+'-fingering-chart';
   return [name+' fingering chart',id,id,'Interactive chart + printable PDF'];
 }),
 ['Rhythm counting systems','rhythm-counting-systems-chart','rhythm-counting-systems','Compare counting systems on one chart'],
 ['Choir hand signs','curwen-hand-signs-poster','solfege-hand-signs','Printable Curwen hand signs poster'],
 ['Beginner sight-reading','beginner-rhythm-sight-reading','sight-reading-exercises','Printable rhythm and choir exercises'],
 ...[0,1,2,3,4,5,6,7,9,10,11,12,15,16,17,18,21,22,23,26].map(i=>[...sheets[i],'music-theory-worksheets','Printable worksheet + answer key'])
];
const themes=[['#12375b','#a8e6d9'],['#412e62','#f7c6ab'],['#124843','#f9dd93']];
const num=i=>String(i+1).padStart(2,'0');
const csv=[['File','Title','Description','Destination','Alt text']];
async function art(i,title,sub,img,vertical=false) {
 const [ink,accent]=themes[i%3];
 const h=vertical?1920:1500;
 await page.setViewportSize({width:vertical?1080:1000,height:h});
 await page.setContent(`<style>
 *{box-sizing:border-box}body{margin:0;background:${ink};color:white;font:500 38px -apple-system,sans-serif;overflow:hidden}
 main{padding:${vertical?155:60}px 68px 0}header{display:flex;align-items:center;gap:18px;font-weight:650}
 header img{width:68px;border-radius:15px}b{margin-left:auto;color:${accent};font-size:28px;letter-spacing:3px}
 h1{font:750 88px/1.04 -apple-system,sans-serif;letter-spacing:-3px;margin:52px 0 23px;text-wrap:balance}
 p{color:${accent};margin:0;font-size:37px;line-height:1.22}
 figure{margin:52px auto;width:94%;background:white;box-shadow:0 0 0 12px ${accent};border-radius:12px;overflow:hidden;transform:rotate(${i%2?1.5:-1.5}deg)}
 figure img{width:100%;display:block}
 footer{position:fixed;bottom:0;background:${accent};color:${ink};width:100%;height:${vertical?315:132}px;padding:37px 66px;font-weight:750;letter-spacing:-1px}
 </style><main><header><img src="img/icon-192.png">Rehearsal<b>FREE PDF</b></header><h1></h1><p></p><figure><img src="img/resources/${img}.png"></figure></main><footer>RehearsalMusic.com/resources</footer>`);
 await page.evaluate(async ([t,s])=>{
   document.querySelector('h1').textContent=t;
   document.querySelector('p').textContent=s;
   await Promise.all([...document.images].map(im=>im.decode()));
   if(document.querySelector('figure').getBoundingClientRect().top>innerHeight*.48)throw Error(t);
 },[title,sub]);
}
for(const [i,[title,img,slug,sub]] of items.entries()){
 await art(i,title,sub,img);
 await page.screenshot({path:out+'/pins/'+num(i)+'.png'});
 const sheet=i>=10;
 const url='https://rehearsalmusic.com/'+slug+(sheet?'#:~:text='+encodeURIComponent(title):'');
 const desc=sheet?`Find “${title}” in Rehearsal’s free music worksheet library. Preview the page and download the PDF with its answer key.`:
   i<3?`Download the free ${title.toLowerCase()} from Rehearsal. ${sub}. Choose the pages you need before printing.`:
   i<7?`Look up a note in the interactive ${title.toLowerCase()} or download the free PDF for a music stand or practice folder.`:
   `${sub}. Open the free ${title.toLowerCase()} resource from Rehearsal to preview and print.`;
 csv.push([num(i)+'.png',title+(sheet?' worksheet with answer key':'')+' | Free PDF',desc,url,title+' preview from Rehearsal. '+sub+'.']);
}
fs.writeFileSync(out+'/pins.csv',csv.map(row=>row.map(s=>'"'+s.replaceAll('"','""')+'"').join(',')).join('\n')+'\n');
// Each vertical reel uses the real first-page previews, with the resource name and link on screen.
const sets=[
 [0,4,6],[1,27,28],[2,10,11],[3,4,5],[7,15,16],[9,8,26],[17,18,19],[20,21,22]
];
for(const [i,ids] of sets.entries()){
 const frames=[];
 for(const [j,id] of ids.entries()){
  const [title,img,,sub]=items[id];
  await art(i,title,sub,img,true);
  const file=num(i)+'-'+j+'.png';
  await page.screenshot({path:tmp+'/'+file});
  frames.push(file);
 }
 const camera=[0,0,1080,1920];
 const timeline={fps:15,scale:1,dir:tmp,bg:frames[0],captions:{},clicks:[],layout:{boxTop:0,boxMaxW:1080,boxMaxH:1920,captionTop:0},
 segs:frames.map(img=>({img,dur:4,cam0:camera,cam1:[22,39,1036,1842]}))};
 fs.writeFileSync(tmp+'/timeline.json',JSON.stringify(timeline));
 execFileSync(here+'/reels/compose',[tmp+'/timeline.json',reels+'/'+num(i)+'.mp4']);
 console.log('Reel',num(i),ids.map(id=>items[id][0]));
}
await browser.close();
fs.rmSync(tmp,{recursive:true});
