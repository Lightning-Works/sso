/** The finished Portal as one small web page with no outside code, so it still works from Arweave if our sites are gone. */
import { WHOLE, viewStyle } from '@/lib/panZoom'
import { FRAME_HOLE } from './frame'
import type { PortalSlide } from './types'

const STILL_MS = 5000
/** Newly stored files show here first, before arweave.net has them. */
const BACKUP = 'https://turbo-gateway.com'

/** Safe inside a <script>, whatever a name contains. */
const data = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')
const text = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export function viewerPage(title: string, frame: string, slides: PortalSlide[]): string {
  const list = slides.map((s) => ({ name: s.name, image: s.image, video: s.video, move: viewStyle(s.view ?? WHOLE).transform }))
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${text(title)}</title>
<style>
html,body{margin:0;height:100%;background:#000}
body{display:grid;place-items:center}
#portal{position:relative;width:min(100vw,100vh);aspect-ratio:1}
#inside{position:absolute;inset:0;margin:auto;width:${FRAME_HOLE * 100}%;height:${FRAME_HOLE * 100}%;border-radius:50%;overflow:hidden}
#inside>*{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .8s}
#inside>.on{opacity:1}
#frame{position:absolute;inset:0;width:100%;height:100%}
</style></head><body><div id="portal"><div id="inside"></div><img id="frame" alt=""></div>
<script>
(function(){
var slides=${data(list)},frame=${data(frame)},still=${STILL_MS},at=-1,timer;
function load(el,url){el.onerror=function(){el.onerror=null;el.src=url.replace(/^https:\\/\\/[^/]+/,${data(BACKUP)})};el.src=url}
var inside=document.getElementById('inside');
var els=slides.map(function(s){
  var el=document.createElement(s.video?'video':'img');
  if(s.video){el.muted=true;el.playsInline=true;el.preload='auto';el.poster=s.image;el.onended=next;el.setAttribute('aria-label',s.name)}else el.alt=s.name;
  el.style.transform=s.move;load(el,s.video||s.image);inside.appendChild(el);return el});
load(document.getElementById('frame'),frame);
function next(){
  clearTimeout(timer);at=(at+1)%els.length;
  els.forEach(function(el,i){el.className=i===at?'on':''});
  var el=els[at],moving=!!slides[at].video;
  if(moving){el.currentTime=0;var p=el.play();if(p)p.catch(function(){})}
  timer=setTimeout(next,moving?still*3:still)}
if(els.length)next();
})();
</script></body></html>
`
}
