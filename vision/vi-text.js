/* T17 Vietnamese text tools for OCR output (offline, no data required; better with the optional lexicon).
   - nfc(): one Unicode form (NFC) everywhere (Tesseract can emit combining marks).
   - syllable grammar: onset + rhyme + tone, written from Vietnamese orthography rules for this project
     (stop-final rhymes -p -t -c -ch take only sắc / nặng; k / gh / ngh before i e ê; c / g / ng elsewhere...).
   - correctToken(): an OCR token that is not a possible Vietnamese syllable is replaced by the closest
     possible syllable when the change is small (tone or hat mark, look-alike letter). With a lexicon
     (word list with frequency rank) only real, common syllables are proposed.
   - correctLine(): token-wise, keeps punctuation, numbers, ALL-CAPS abbreviations, foreign words with
     letters Vietnamese does not use (f j w z), and fixes O/0 l/1 inside numbers.
   UMD: window.T17ViText in the renderer / worker, module.exports in Node (tests, benchmark). */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.T17ViText=factory()})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VERSION='1.0.0';
const nfc=s=>String(s==null?'':s).normalize('NFC');
// tones: 0 ngang, 1 huyền (grave), 2 sắc (acute), 3 hỏi (hook), 4 ngã (tilde), 5 nặng (dot below)
const TONE_MARK={'\u0300':1,'\u0301':2,'\u0309':3,'\u0303':4,'\u0323':5};
const MARK_OF=['','\u0300','\u0301','\u0309','\u0303','\u0323'];
// Splits a word into {base (no tone, with hats, NFC), tone, pos (index of the toned letter in base or -1)}
function splitTone(w){const d=nfc(w).normalize('NFD');let tone=0,pos=-1,base='',k=-1;
 for(const ch of d){if(TONE_MARK[ch]!=null){if(tone&&tone!==TONE_MARK[ch])return null;tone=TONE_MARK[ch];pos=k;continue}base+=ch;if(!/[\u0300-\u036f]/.test(ch))k++}
 return {base:base.normalize('NFC'),tone,pos}}
const ONSETS=['ngh','ng','nh','ch','gh','gi','kh','ph','qu','th','tr','b','c','d','đ','g','h','k','l','m','n','p','r','s','t','v','x',''];
const RHYMES=('a ai ao au ay ac ach am an ang anh ap at ăc ăm ăn ăng ăp ăt âc âm ân âng âp ât âu ây '+
 'e eo ec em en eng ep et ê êch êm ên ênh êp êt êu '+
 'i ia ich im in inh ip it iu iêc iêm iên iêng iêp iêt iêu '+
 'o oa oac oach oai oam oan oang oanh oao oap oat oay oc oe oen oeo oet oi om on ong op ot ooc oong oăc oăm oăn oăng oăt '+
 'ô ôc ôi ôm ôn ông ôp ôt ơ ơi ơm ơn ơp ơt '+
 'u ua uân uâng uât uây uc uê uêch uênh ui um un ung up ut uơ uy uya uych uyên uyêt uynh uyt uyu uôc uôi uôm uôn uông uôt '+
 'ư ưa ưc ưi ưm ưn ưng ưt ưu ươc ươi ươm ươn ương ươp ươt ươu y yêm yên yêt yêu ynh yt ych êng').split(' ');
const RHYME_SET=new Set(RHYMES);
const STOP=/(p|t|c|ch)$/;
const FRONT=/^[ieêy]/;
// Is (onset, rhyme, tone) a possible Vietnamese syllable? (spelling rules, lower case, toneless rhyme)
function okSplit(on,rh,tone){
 if(!RHYME_SET.has(rh))return false;
 if(STOP.test(rh)&&tone!==2&&tone!==5)return false;
 if(on==='k'||on==='gh'||on==='ngh'){if(!FRONT.test(rh))return false}
 else if((on==='c'||on==='ng'||(on==='g'&&!/^i/.test(rh)))&&FRONT.test(rh))return false;
 if(/^y(nh|t|ch)$/.test(rh)&&on!=='qu'&&on!=='h'&&on!=='kh'&&on!=='t'&&on!=='th')return false;
 if(rh==='êng'&&on!=='gi')return false;
 if(on==='qu'){if(/^[uư]/.test(rh)||/^o/.test(rh))return false}
 else if(/^u[aâeêyơ]/.test(rh)&&on==='q')return false;
 if(on==='gi'&&/^i/.test(rh)&&rh!=='i'&&rh!=='iêng'&&rh!=='iêt'&&rh!=='iêu'&&rh!=='iên'&&rh!=='iêm')return false;
 if(on==='c'&&/^u[yêơâ]/.test(rh))return false; // qu- spelling instead
 return true}
function parse(base){const b=base.toLowerCase();const out=[];for(const on of ONSETS){if(!b.startsWith(on))continue;let rh=b.slice(on.length);
  if(on==='gi'&&rh==='')rh='i';// "gì"
  out.push([on,rh])}return out}
function isSyllable(w){const s=splitTone(w);if(!s||!s.base||!/^[a-zăâđêôơư]+$/i.test(s.base))return false;
 return parse(s.base).some(([on,rh])=>okSplit(on,rh,s.tone))}
// Where the tone mark goes (modern placement): hat vowel first (ơ in ươ), else the last vowel when a final
// consonant follows, else oa/oe/uy -> second vowel, else the first vowel of the rhyme.
const V='aăâeêioôơuưy';
function tonePos(on,rh){const vs=[];for(let i=0;i<rh.length;i++)if(V.includes(rh[i]))vs.push(i);if(!vs.length)return -1;
 const hat=vs.filter(i=>'ăâêôơư'.includes(rh[i]));if(hat.length)return on.length+hat[hat.length-1];
 const last=vs[vs.length-1],coda=last<rh.length-1;if(coda||vs.length===1)return on.length+last;
 if(vs.length===3)return on.length+vs[1];
 if(/^(oa|oe|uy)/.test(rh))return on.length+vs[1];
 return on.length+vs[0]}
function render(on,rh,tone){const s=on+rh;if(!tone)return s;const p=tonePos(on,rh);if(p<0)return s;return (s.slice(0,p+1)+MARK_OF[tone]).normalize('NFC')+s.slice(p+1)}
// all possible syllables (toneless base -> list of {on,rh,tones})
let ALL=null;
function allSyllables(){if(ALL)return ALL;ALL=[];for(const on of ONSETS)for(const rh of RHYMES)for(let t=0;t<6;t++)if(okSplit(on,rh,t))ALL.push({on,rh,tone:t,base:on+rh,text:render(on,rh,t)});return ALL}
/* ---------------- weighted edit distance on toneless bases ---------------- */
const HAT={'a':'a','ă':'a','â':'a','e':'e','ê':'e','o':'o','ô':'o','ơ':'o','u':'u','ư':'u','d':'d','đ':'d','i':'i','y':'i'};
const LOOK=[['n','u'],['n','h'],['h','b'],['c','e'],['o','a'],['a','u'],['l','i'],['l','t'],['i','t'],['r','v'],['g','q'],['m','n'],['c','o'],['e','o'],['v','u'],['y','g'],['n','r'],['a','d'],['h','k'],['i','j'],['t','f'],['s','x'],['g','y'],['b','l'],['n','m']];
const LOOKS=new Set(LOOK.flatMap(([a,b])=>[a+b,b+a]));
function subCost(a,b){if(a===b)return 0;if(HAT[a]&&HAT[a]===HAT[b])return .35;if(LOOKS.has(a+b))return .7;return 1}
function dist(a,b,cap){const n=a.length,m=b.length;if(Math.abs(n-m)>cap+1)return 99;let prev=new Float32Array(m+1),cur=new Float32Array(m+1);for(let j=0;j<=m;j++)prev[j]=j*.9;
 for(let i=1;i<=n;i++){cur[0]=i*.9;let best=cur[0];for(let j=1;j<=m;j++){let v=Math.min(prev[j]+.9,cur[j-1]+.9,prev[j-1]+subCost(a[i-1],b[j-1]));
   if(i>1&&j>1){const two=a.slice(i-2,i),one=b[j-1];if((two==='rn'&&one==='m')||(two==='cl'&&one==='d')||(two==='ii'&&one==='u')||(two==='in'&&one==='m'))v=Math.min(v,prev[j-1]-subCost(a[i-1],b[j-1])+(i>=2?0:0)+.6)}
   cur[j]=v;if(v<best)best=v}
  if(best>cap+.5)return 99;[prev,cur]=[cur,prev]}return prev[m]}
/* ---------------- lexicon (optional) ---------------- */
let LEX=null;// Map lower-case syllable -> rank (0 = most frequent)
function setLexicon(words){LEX=new Map();let r=0;for(const w0 of words){const w=nfc(w0).trim().toLowerCase();if(!w||LEX.has(w))continue;if(!/^[a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]+$/.test(w))continue;LEX.set(w,r++)}CAND=null;return LEX.size}
function hasLexicon(){return !!(LEX&&LEX.size)}
let CAND=null;
function candidates(){if(CAND)return CAND;const all=allSyllables();
 CAND=all.map(s=>{const r=LEX?LEX.get(s.text):null;return Object.assign({},s,{rank:r==null?null:r})}).filter(s=>!LEX||s.rank!=null);
 return CAND}
function prior(c){if(!LEX)return 0;return Math.log10(10+c.rank)*.12}// 0.12 (top words) .. 0.5 (rank 7000)
function caseLike(src,out){if(src===src.toUpperCase()&&src!==src.toLowerCase()&&src.length>1)return out.toUpperCase();if(src[0]&&src[0]===src[0].toUpperCase()&&src[0]!==src[0].toLowerCase())return out[0].toUpperCase()+out.slice(1);return out}
// Returns {text, changed, cost} for one letters-only token.
function correctToken(tok,opt){opt=opt||{};const src=nfc(tok);
 if(!src||!/^[\p{L}]+$/u.test(src))return {text:src,changed:false};
 const low=src.toLowerCase();
 if(isSyllable(low))return {text:src,changed:false};// a possible syllable is never changed (the word list is not complete)
 if(src.length>1&&src===src.toUpperCase())return {text:src,changed:false};// abbreviation (ODF, HN, TCT)
 if(/[fjwz]/i.test(src)&&!/[ăâđêôơư\u0300-\u036f]/i.test(src.normalize('NFD')))return {text:src,changed:false};// foreign word
 // "uơ"/"ưo" before a final consonant only exists as "ươ" (người, đường, nước): the horn the OCR dropped
 const horn=low.normalize('NFD').replace(/u(?=o\u031B[\u0300-\u0323]*[cmnpti])/g,'u\u031B').replace(/(u\u031B)o(?![\u031B])(?=[\u0300-\u0323]*[cmnpti])/g,'$1o\u031B').normalize('NFC');
 if(horn!==low&&isSyllable(horn))return {text:caseLike(src,horn),changed:true,cost:.1,why:'horn'};
 const s=splitTone(low);const len=(s&&s.base||low).length;if(len>7)return {text:src,changed:false};
 const cap=len<=2?.5:len<=3?.8:1.1;const r=nearest(low,cap,false);
 if(!r)return {text:src,changed:false};
 return {text:caseLike(src,r.text),changed:true,cost:r.cost,why:'syllable'}}
function nearest(low,cap,toneHatOnly){const s=splitTone(low)||{base:low.normalize('NFD').replace(/[\u0300\u0301\u0303\u0309\u0323]/g,'').normalize('NFC'),tone:0};
 let best=null,second=Infinity;
 for(const c of candidates()){let d=dist(s.base,c.base,cap);if(d>cap)continue;if(toneHatOnly&&(c.base.length!==s.base.length||[...c.base].some((ch,i)=>HAT[ch]?HAT[ch]!==HAT[s.base[i]]:ch!==s.base[i])))continue;
  d+=c.tone===s.tone?0:.3;const score=d+prior(c);if(d>cap)continue;
  if(!best||score<best.score){if(best)second=Math.min(second,best.score);best={text:c.text,cost:d,score}}else second=Math.min(second,score)}
 if(!best)return null;if(second-best.score<.05&&best.cost>.35)return null;// ambiguous: leave it for the user
 return best}
const NUMFIX={'O':'0','o':'0','D':'0','Q':'0','l':'1','I':'1','|':'1','i':'1','S':'5','s':'5','B':'8','Z':'2','z':'2','g':'9','q':'9'};
function fixNumber(t){// "O2" -> "02", "2O" -> "20", "l5" -> "15" when the token is mostly digits
 const d=(t.match(/\d/g)||[]).length,L=(t.match(/[A-Za-z|]/g)||[]).length;if(!d||d<L||L>2)return t;
 if(/^\d+[a-zA-Z]{1,3}$/.test(t)&&/(m|cm|mm|km|kg|g|m2|đ|h|ha|l|ml|k)$/i.test(t))return t;// units: 85m, 20cm
 return t.replace(/[OoDQlI|SsBZzgq]/g,ch=>NUMFIX[ch]||ch)}
// Corrects one OCR line. Returns {text, changes:[{from,to,index}]}.
function correctLine(line,opt){opt=opt||{};const src=nfc(line);const changes=[];let idx=0;
 const parts=src.split(/(\s+)/);
 const out=parts.map(p=>{if(!p||/^\s+$/.test(p))return p;idx++;
  const m=p.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}|]+(?:[.,:/\-][\p{L}\p{N}]+)*)([^\p{L}\p{N}]*)$/u);if(!m)return p;
  let [,pre,core,post]=m;let fixed=core;
  if(/\d/.test(core))fixed=fixNumber(core);
  else if(/^[\p{L}]+$/u.test(core)&&opt.words!==false){const r=correctToken(core,opt);fixed=r.text}
  if(fixed!==core)changes.push({from:core,to:fixed,index:idx-1});
  return pre+fixed+post});
 return {text:out.join(''),changes}}
return {VERSION,nfc,splitTone,isSyllable,render,allSyllables,correctToken,correctLine,fixNumber,setLexicon,hasLexicon,RHYMES,ONSETS};
});
