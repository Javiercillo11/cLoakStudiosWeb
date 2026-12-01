const { chromium } = require('/home/javiersanchez/projects/arcade/node_modules/playwright');
(async()=>{const b=await chromium.launch();
for (const [f,w,h] of [['laptop',2560,1600],['phone',1080,2300],['dash',1600,1040]]) for (const l of ['es','en']) {
 const p=await b.newPage({viewport:{width:w,height:h}});await p.goto(`file://${__dirname}/${f}.html?${l}`);await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(300);
 await p.screenshot({path:`${__dirname}/${f}_${l}.png`});await p.close();}
await b.close();})();
