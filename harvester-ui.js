/* T17 Image Harvester — page side (third app mode, F3).
   Talks to the Electron main process through window.T17Harvester (electron/preload.cjs).
   Areas: Sources · Filters · Gallery · Download Settings · Download Manager (+ session history). */
'use strict';
(function(){
const API=window.T17Harvester;
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const kb=b=>b>=1048576?(b/1048576).toFixed(1)+' MB':b>=1024?Math.round(b/1024)+' KB':(b||0)+' B';
const TYPES=['jpg','png','gif','webp','avif','svg','bmp','ico','tif','heic'];
const STATUS={idle:'Chưa chạy',running:'Đang quét',downloading:'Đang tải',paused:'Tạm dừng',stopping:'Đang dừng…',stopped:'Đã dừng',done:'Hoàn tất',interrupted:'Bị gián đoạn'};
const H={undo:[],redo:[],cursor:null,viewer:null,cfg:null,state:null,images:new Map(),order:[],sel:new Set(),view:'match',sort:'found',sessions:[],tab:'sources',active:false,ui:null,setStatus:()=>{},app:null};

function init(host){
 H.setStatus=host.setStatus||(()=>{});H.app=host.app;
 const root=document.createElement('section');root.id='harvester';root.className='harvest-only';root.setAttribute('aria-label','Image Harvester');
 document.body.append(root);
 if(!API){root.className='hv-nodesk harvest-only';root.innerHTML='<div><h2>T17 Image Harvester</h2><p>Chức năng thu thập ảnh từ website chỉ có trong bản desktop (tệp .exe), vì trình duyệt không cho phép trang web tải ảnh từ website khác và ghi vào thư mục trên máy.</p></div>';return {setActive(){}}}
 root.innerHTML=layout();H.ui=root;
 bind(root);
 API.init().then(r=>{H.cfg=r.config;H.sessions=r.sessions||[];writeForm();if(r.state)loadState(r.state);renderSessions();updateDm()}).catch(e=>log('error',e.message));
 API.onEvent(onEvent);
 return {setActive(on){H.active=on;if(on){H.setStatus('Image Harvester · nhập URL, chọn bộ lọc rồi bấm Bắt đầu quét');relayout()}}};
}

/* ---------------- layout ---------------- */
function layout(){return `
<aside class="hv-side">
 <div class="hv-tabs" role="tablist"><button data-htab="sources" class="active">1 · Nguồn</button><button data-htab="filters">2 · Bộ lọc</button><button data-htab="save">4 · Lưu tệp</button><button data-htab="history">Lịch sử</button></div>
 <div class="hv-pane" data-hpane="sources">
  <div class="hv-sec"><h4>URL cần quét</h4>
   <textarea id="hvUrls" rows="6" spellcheck="false" placeholder="https://example.com/travel/&#10;Mỗi dòng một URL"></textarea>
   <div class="hv-row" style="margin-top:6px"><button class="hv-btn" data-h="importList" title="Ctrl+O">Nhập TXT / CSV…</button><button class="hv-btn" data-h="clearUrls">Xóa</button><span class="hv-hint" id="hvUrlCount"></span></div></div>
  <div class="hv-sec"><h4>Độ sâu và phạm vi</h4>
   <div class="hv-f"><label>Độ sâu quét (0 = chỉ trang nhập)<input class="hv-in" type="number" min="0" max="50" id="hvDepth" data-k="sources.depth"></label>
    <label>Tối đa số trang<input class="hv-in" type="number" min="1" max="100000" data-k="sources.maxPages"></label></div>
   <div class="hv-f one"><label>Giới hạn phạm vi<select class="hv-in" data-k="sources.scope"><option value="page">Chỉ đúng trang đã nhập</option><option value="folder">Cùng thư mục URL</option><option value="domain">Cùng tên miền</option><option value="subdomains">Tên miền và các subdomain</option></select></label></div>
   <label class="hv-chk"><input type="checkbox" data-k="sources.renderJs">Dựng trang bằng JavaScript (trang tải ảnh bằng script; chậm hơn)</label>
   <label class="hv-chk"><input type="checkbox" data-k="sources.includeCss">Lấy ảnh nền trong tệp CSS</label>
   <label class="hv-chk"><input type="checkbox" data-k="sources.followFrames">Quét cả iframe cùng phạm vi</label>
   <div class="hv-f"><label>srcset<select class="hv-in" data-k="sources.srcset"><option value="largest">Chỉ bản lớn nhất</option><option value="all">Mọi kích thước</option></select></label>
    <label>Máy chủ ảnh<select class="hv-in" data-k="sources.imageHosts"><option value="any">Mọi nơi (kể cả CDN)</option><option value="scope">Chỉ trong phạm vi</option></select></label></div></div>
  <details class="hv-adv"><summary>Giới hạn mạng (nâng cao)</summary>
   <div class="hv-f"><label>Kết nối đồng thời<input class="hv-in" type="number" min="1" max="16" data-k="limits.concurrency"></label><label>Nghỉ mỗi máy chủ (ms)<input class="hv-in" type="number" min="200" max="60000" step="100" data-k="limits.perHostDelayMs"></label></div>
   <div class="hv-f"><label>Timeout (giây)<input class="hv-in" type="number" min="3" max="120" data-k="limits.timeoutSec"></label><label>Thử lại khi lỗi mạng<input class="hv-in" type="number" min="0" max="5" data-k="limits.retries"></label></div>
   <div class="hv-f"><label>Ảnh tối đa (MB/tệp)<input class="hv-in" type="number" min="0.1" max="200" step="0.5" data-k="limits.maxImageMB"></label><label>Trang tối đa (MB)<input class="hv-in" type="number" min="0.1" max="50" step="0.5" data-k="limits.maxPageMB"></label></div>
   <div class="hv-f"><label>Số ảnh tối đa<input class="hv-in" type="number" min="1" max="100000" data-k="limits.maxImages"></label><label>Tổng dung lượng (MB)<input class="hv-in" type="number" min="1" max="100000" data-k="limits.maxTotalMB"></label></div>
   <p class="hv-hint">Ứng dụng luôn tuân theo robots.txt và Crawl-delay, giảm tốc khi máy chủ báo 429/503, không vượt CAPTCHA hay trang yêu cầu đăng nhập, và chặn địa chỉ mạng nội bộ.</p></details>
  <div class="hv-sec"><h4>Cấu hình</h4><div class="hv-row"><button class="hv-btn" data-h="saveCfg">Lưu làm mặc định</button><button class="hv-btn" data-h="exportCfg">Xuất JSON…</button><button class="hv-btn" data-h="importCfg">Nhập JSON…</button></div></div>
 </div>
 <div class="hv-pane" data-hpane="filters" hidden>
  <div class="hv-sec"><h4>Kết hợp điều kiện</h4><div class="hv-seg" data-seg="filters.combine"><button data-v="and">Tất cả (AND)</button><button data-v="or">Bất kỳ (OR)</button></div>
   <p class="hv-hint">Chỉ các điều kiện bạn đã đặt mới được tính. Từ khóa loại trừ và ảnh trùng luôn bị loại.</p></div>
  <div class="hv-sec"><h4>Kích thước (pixel)</h4>
   <div class="hv-f"><label>Rộng tối thiểu<input class="hv-in" type="number" min="0" data-k="filters.minWidth" placeholder="0 = bỏ qua"></label><label>Rộng tối đa<input class="hv-in" type="number" min="0" data-k="filters.maxWidth" placeholder="0 = bỏ qua"></label></div>
   <div class="hv-f"><label>Cao tối thiểu<input class="hv-in" type="number" min="0" data-k="filters.minHeight" placeholder="0 = bỏ qua"></label><label>Cao tối đa<input class="hv-in" type="number" min="0" data-k="filters.maxHeight" placeholder="0 = bỏ qua"></label></div>
   <div class="hv-f"><label>Tỷ lệ rộng/cao từ<input class="hv-in" type="number" min="0" step="0.05" data-k="filters.minRatio" placeholder="vd 1.2"></label><label>đến<input class="hv-in" type="number" min="0" step="0.05" data-k="filters.maxRatio" placeholder="vd 2"></label></div>
   <div class="hv-row"><button class="hv-btn" data-preset="big">≥ 800 px</button><button class="hv-btn" data-preset="land">Ngang</button><button class="hv-btn" data-preset="port">Dọc</button><button class="hv-btn" data-preset="square">Vuông</button><button class="hv-btn" data-preset="none">Bỏ</button></div></div>
  <div class="hv-sec"><h4>Dung lượng tệp (KB)</h4>
   <div class="hv-f"><label>Tối thiểu<input class="hv-in" type="number" min="0" data-k="filters.minKB" placeholder="0 = bỏ qua"></label><label>Tối đa<input class="hv-in" type="number" min="0" data-k="filters.maxKB" placeholder="0 = bỏ qua"></label></div></div>
  <div class="hv-sec"><h4>Định dạng</h4><div class="hv-chips" id="hvTypes">${TYPES.map(t=>'<label><input type="checkbox" value="'+t+'">'+t.toUpperCase()+'</label>').join('')}</div></div>
  <div class="hv-sec"><h4>Từ khóa</h4>
   <div class="hv-f one"><label>Phải có (cách nhau bằng dấu phẩy)<input class="hv-in" data-k="filters.include" placeholder="vd: hanoi, ho guom"></label></div>
   <div class="hv-seg" data-seg="filters.includeMode" style="margin-bottom:8px"><button data-v="any">Có ít nhất một từ</button><button data-v="all">Có đủ mọi từ</button></div>
   <div class="hv-f one"><label>Loại trừ<input class="hv-in" data-k="filters.exclude" placeholder="vd: logo, icon, banner, avatar"></label></div>
   <div class="hv-hint">Tìm trong:</div><div class="hv-chips" id="hvFields">${[['url','URL'],['filename','Tên tệp'],['alt','Alt text'],['title','Tiêu đề'],['context','Nội dung xung quanh']].map(([v,l])=>'<label><input type="checkbox" value="'+v+'">'+l+'</label>').join('')}</div>
   <p class="hv-hint">Không phân biệt hoa thường và dấu tiếng Việt: "ho guom" khớp "Hồ Gươm".</p></div>
  <label class="hv-chk"><input type="checkbox" data-k="filters.dedupe">Loại ảnh trùng nội dung (so sánh mã băm SHA-256)</label>
  <p class="hv-hint">Bộ lọc áp dụng ngay cho ảnh đã quét. Trước khi tải, những ảnh chắc chắn không đạt (từ khóa, đuôi tệp) được bỏ qua để tiết kiệm băng thông.</p>
 </div>
 <div class="hv-pane" data-hpane="save" hidden>
  <div class="hv-sec"><h4>Thư mục gốc</h4><div class="hv-row" style="flex-wrap:nowrap"><input class="hv-in" data-k="download.root" id="hvRoot" spellcheck="false"><button class="hv-btn" data-h="pickFolder">Chọn…</button></div>
   <div class="hv-row" style="margin-top:6px"><button class="hv-btn" data-h="openRoot">Mở thư mục</button></div></div>
  <div class="hv-sec"><h4>Cách lưu</h4><div class="hv-seg" data-seg="download.mode"><button data-v="structure" title="Lưu theo tên miền và thư mục URL">A · Cấu trúc website</button><button data-v="flat" title="Mọi ảnh vào chung một thư mục">B · Thư mục chung</button></div></div>
  <div class="hv-sec"><h4>Đặt tên tệp</h4>
   <div class="hv-f one"><label>Mẫu tên<select class="hv-in" data-k="download.naming"><option value="original">Original · image01.jpg</option><option value="yymmdd">YYMMDD · image01_261219.jpg</option><option value="yymmdd_hhmm">YYMMDD_HHMM · image01_261219_1830.jpg</option><option value="yymmdd_hhmmss">YYMMDD_HHMMSS · image01_261219_183025.jpg</option></select></label></div>
   <label class="hv-chk"><input type="checkbox" data-k="download.timestamp">Thêm thời gian tải (giờ máy, lúc lưu thành công)</label>
   <div class="hv-f three"><label>Dấu phân cách<select class="hv-in" data-k="download.separator"><option value="_">_ gạch dưới</option><option value="-">- gạch ngang</option><option value=".">. chấm</option><option value=" ">khoảng trắng</option><option value="">không có</option></select></label>
    <label>Tiền tố<input class="hv-in" data-k="download.prefix" maxlength="40"></label><label>Hậu tố<input class="hv-in" data-k="download.suffix" maxlength="40"></label></div>
   <div class="hv-f one"><label>Khi trùng tên<select class="hv-in" data-k="download.collision"><option value="counter">Thêm số thứ tự (_2, _3…)</option><option value="hash">Thêm mã băm ngắn (_a1b2c3d4)</option></select></label></div>
   <label class="hv-chk"><input type="checkbox" data-k="download.writeMetadata">Ghi metadata (t17-harvester-metadata.jsonl)</label>
   <div class="hv-hint">Ví dụ đường dẫn:</div><div class="hv-example" id="hvExample"></div>
   <p class="hv-hint">Không bao giờ ghi đè tệp có sẵn. Ký tự không hợp lệ trên Windows được thay bằng "_", đường dẫn quá dài được rút gọn kèm mã băm. Phần mở rộng gốc được giữ; nếu URL không có đuôi ảnh thì dùng đúng định dạng thật của tệp.</p></div>
 </div>
 <div class="hv-pane" data-hpane="history" hidden>
  <div class="hv-sec"><h4>Phiên quét đã lưu</h4><div id="hvSessions"></div></div>
  <div class="hv-sec"><h4>Bộ nhớ đệm ảnh</h4><p class="hv-hint" id="hvCache">Ảnh đã quét được giữ trên máy để xem lại khi offline.</p><button class="hv-btn warn" data-h="clearCache">Xóa bộ nhớ đệm</button></div>
 </div>
</aside>
<section class="hv-gal" aria-label="3 · Thư viện ảnh">
 <div class="hv-gbar">
  <div class="hv-gl">
   <select id="hvView" title="Hiển thị"><option value="match">Ảnh đạt bộ lọc</option><option value="all">Tất cả ảnh</option><option value="rej">Ảnh bị loại</option><option value="err">Ảnh lỗi</option><option value="saved">Đã lưu</option><option value="hidden">Đã ẩn (Delete)</option></select>
   <select id="hvSort" title="Sắp xếp"><option value="found">Thứ tự tìm thấy</option><option value="px">Điểm ảnh lớn nhất</option><option value="kb">Dung lượng lớn nhất</option><option value="name">Tên tệp</option></select>
   <label class="hv-zoom" title="Cỡ ảnh thu nhỏ (Ctrl + / Ctrl −, Ctrl+0 mặc định)"><svg class="i"><use href="#i-zoomout"/></svg><input type="range" id="hvThumb" min="110" max="420" step="10" value="210"><svg class="i"><use href="#i-zoomin"/></svg></label>
   <div class="hv-seg hv-fit" title="Cách hiện ảnh trong ô (F)"><button data-fit="contain" class="on">Vừa ô</button><button data-fit="cover">Lấp đầy</button></div>
   <span class="count" id="hvCount"></span>
  </div>
  <div class="hv-gr">
   <button class="hv-btn" data-h="toStudio" title="Mở ảnh đã chọn trong Sketch Studio (Ctrl+E)">→ Studio</button><button class="hv-btn" data-h="toFocus" title="Mở ảnh đã chọn trong Sketch Focus (Ctrl+Shift+E)">→ Focus</button>
   <button class="hv-btn" data-h="dlSel" id="hvDlSel" title="Ctrl+S">Tải ảnh đã chọn</button><button class="hv-btn pri" data-h="dlAll" id="hvDlAll" title="Ctrl+Shift+S">Tải tất cả ảnh đạt</button>
  </div>
 </div>
 <div class="hv-grid" id="hvGrid" tabindex="0"><div class="hv-empty">Chưa có ảnh. Nhập URL ở bên trái và bấm <b>Bắt đầu quét</b>.</div></div>
 <div class="hv-viewer" id="hvViewer" hidden>
  <div class="hv-vbar"><span class="nm" id="hvVName"></span><span class="hv-hint" id="hvVPos"></span><span class="sp"></span>
   <button class="hv-btn" data-v="prev" title="Ảnh trước (←)">‹</button><button class="hv-btn" data-v="next" title="Ảnh sau (→)">›</button>
   <button class="hv-btn" data-v="out" title="Thu nhỏ (−)">−</button><span class="hv-hint" id="hvVZoom">100%</span><button class="hv-btn" data-v="in" title="Phóng to (+)">+</button>
   <button class="hv-btn" data-v="fit" title="Vừa khung (Ctrl+0)">Vừa khung</button><button class="hv-btn" data-v="actual" title="Kích thước thật (Ctrl+1)">100%</button>
   <button class="hv-btn" data-v="sel" id="hvVSel" title="Chọn / bỏ chọn ảnh này (Enter)">Chọn</button><button class="hv-btn" data-v="studio" title="Ctrl+E">→ Studio</button><button class="hv-btn" data-v="focus" title="Ctrl+Shift+E">→ Focus</button>
   <button class="hv-btn" data-v="close" title="Đóng (Esc)">Đóng</button></div>
  <div class="hv-vstage" id="hvVStage"><img id="hvVImg" alt="" draggable="false"></div>
  <div class="hv-vinfo" id="hvVInfo"></div>
 </div>
</section>

<section class="hv-dm collapsed" id="hvDm" aria-label="5 · Quản lý tải">
 <div class="hv-dmhead">
  <span class="hv-stt" id="hvState">Chưa chạy</span>
  <button class="hv-btn pri" data-h="start" id="hvStart" title="Ctrl+Enter">Bắt đầu quét</button><button class="hv-btn" data-h="pause" id="hvPause" title="Ctrl+P">Tạm dừng</button><button class="hv-btn" data-h="resume" id="hvResume">Tiếp tục</button><button class="hv-btn warn" data-h="stop" id="hvStop" title="Ctrl+. ">Dừng</button><button class="hv-btn" data-h="retry" id="hvRetry">Thử lại lỗi</button>
  <div class="hv-bars"><div class="hv-bar"><span><em>Trang</em><em id="hvPg">0</em></span><i><b id="hvPgB"></b></i></div><div class="hv-bar"><span><em>Ảnh quét</em><em id="hvIm">0</em></span><i><b id="hvImB"></b></i></div><div class="hv-bar"><span><em>Đã lưu</em><em id="hvSv">0</em></span><i><b id="hvSvB"></b></i></div></div>
  <span class="hv-hint" id="hvSpeed" style="margin:0;min-width:90px;text-align:right"></span>
  <button class="hv-btn" data-h="toggleDm" id="hvLogBtn" title="Ẩn/hiện nhật ký (Ctrl+L)">Nhật ký</button>
 </div>
 <div class="hv-dmbody hv-log" id="hvLog"></div>
</section>`}

/* ---------------- config form ---------------- */
const get=(o,k)=>k.split('.').reduce((a,x)=>a&&a[x],o);
const set=(o,k,v)=>{const p=k.split('.');let a=o;for(let i=0;i<p.length-1;i++)a=a[p[i]];a[p[p.length-1]]=v};
function writeForm(){
 const r=H.ui,c=H.cfg;
 r.querySelector('#hvUrls').value=c.sources.urls.join('\n');countUrls();
 r.querySelectorAll('[data-k]').forEach(e=>{const v=get(c,e.dataset.k);if(e.type==='checkbox')e.checked=!!v;else e.value=v==null?'':(typeof v==='number'&&v===0&&e.placeholder?'':v)});
 r.querySelectorAll('[data-seg]').forEach(s=>s.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===get(c,s.dataset.seg))));
 r.querySelectorAll('#hvTypes input').forEach(i=>i.checked=c.filters.types.includes(i.value));
 r.querySelectorAll('#hvFields input').forEach(i=>i.checked=c.filters.fields.includes(i.value));
 example();
}
function readForm(){
 const r=H.ui,c=H.cfg;
 c.sources.urls=r.querySelector('#hvUrls').value.split(/\s*\n\s*/).map(s=>s.trim()).filter(Boolean);
 r.querySelectorAll('[data-k]').forEach(e=>{const k=e.dataset.k;if(e.type==='checkbox')set(c,k,e.checked);else if(e.type==='number')set(c,k,e.value===''?0:+e.value);else set(c,k,e.value)});
 c.filters.types=[...r.querySelectorAll('#hvTypes input:checked')].map(i=>i.value);
 c.filters.fields=[...r.querySelectorAll('#hvFields input:checked')].map(i=>i.value);
 return c;
}
function countUrls(){const n=H.ui.querySelector('#hvUrls').value.split('\n').filter(s=>s.trim()).length;H.ui.querySelector('#hvUrlCount').textContent=n?n+' URL':''}
const pad=n=>String(n).padStart(2,'0');
function example(){
 const d=H.cfg.download,now=new Date(),sep=d.separator;
 const ymd=pad(now.getFullYear()%100)+pad(now.getMonth()+1)+pad(now.getDate()),hm=pad(now.getHours())+pad(now.getMinutes()),s=pad(now.getSeconds());
 const st=!d.timestamp||d.naming==='original'?'':d.naming==='yymmdd'?ymd:d.naming==='yymmdd_hhmm'?ymd+sep+hm:ymd+sep+hm+s;
 const name=d.prefix+'image01'+d.suffix+(st?sep+st:'')+'.jpg';
 const root=(d.root||'D:\\Images').replace(/[\\/]+$/,''),slash=root.includes('/')&&!root.includes('\\')?'/':'\\';
 H.ui.querySelector('#hvExample').textContent=d.mode==='flat'?root+slash+name:[root,'example.com','travel','hanoi',name].join(slash);
}
let filterTimer=null;
function onFormChange(e){
 readForm();example();
 if(e&&e.target&&e.target.id==='hvUrls')countUrls();
 const inFilters=e&&e.target&&e.target.closest('[data-hpane=filters]');
 if(inFilters&&H.state){clearTimeout(filterTimer);filterTimer=setTimeout(()=>API.setFilters(H.cfg.filters).then(loadState).catch(err=>log('error',err.message)),220)}
 const inSave=e&&e.target&&e.target.closest('[data-hpane=save]');
 if(inSave&&H.state)API.setDownload(H.cfg.download).catch(()=>{});
}
const PRESETS={big:{minWidth:800,minHeight:800,maxWidth:0,maxHeight:0,minRatio:0,maxRatio:0},land:{minRatio:1.15,maxRatio:0},port:{minRatio:0,maxRatio:0.87},square:{minRatio:0.9,maxRatio:1.1},none:{minWidth:0,maxWidth:0,minHeight:0,maxHeight:0,minRatio:0,maxRatio:0}};

/* ---------------- events ---------------- */
function bind(r){
 r.addEventListener('input',onFormChange);r.addEventListener('change',onFormChange);
 r.querySelectorAll('[data-htab]').forEach(b=>b.onclick=()=>tab(b.dataset.htab));
 r.querySelectorAll('[data-seg]').forEach(s=>s.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;set(H.cfg,s.dataset.seg,b.dataset.v);s.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));onFormChange({target:s})}));
 r.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{Object.assign(H.cfg.filters,PRESETS[b.dataset.preset]);writeForm();onFormChange({target:b})});
 r.addEventListener('click',e=>{const b=e.target.closest('[data-h]');if(!b||b.disabled)return;const f=ACT[b.dataset.h];if(f)Promise.resolve(f(b)).catch(err=>{log('error',err.message);H.setStatus('Lỗi: '+err.message)})});
 r.querySelector('#hvView').onchange=e=>{H.view=e.target.value;renderGrid()};
 r.querySelector('#hvSort').onchange=e=>{H.sort=e.target.value;renderGrid()};
 const thumb=r.querySelector('#hvThumb'),grid=r.querySelector('#hvGrid');
 const savedThumb=+localStorage.getItem('t17h.thumb')||210;thumb.value=savedThumb;setThumb(savedThumb);
 thumb.addEventListener('input',()=>setThumb(+thumb.value));
 setFit(localStorage.getItem('t17h.fit')||'contain');
 r.querySelectorAll('[data-fit]').forEach(b=>b.onclick=()=>setFit(b.dataset.fit));
 grid.addEventListener('click',e=>{const c=e.target.closest('.hv-card');if(!c){if(e.target===grid&&!e.ctrlKey&&!e.shiftKey)ACT.selNone();return}
   const id=c.dataset.id,box=e.target.matches('input[type=checkbox]');
   if(e.target.closest('.zoom')){openViewer(id);return}
   clickSelect(id,{toggle:box||e.ctrlKey||e.metaKey,range:e.shiftKey})});
 grid.addEventListener('error',e=>{const t=e.target;if(t.tagName==='IMG'&&t.classList.contains('th')){const d=document.createElement('div');d.className='ph';d.textContent='Không xem trước được định dạng này (tệp vẫn tải được)';t.replaceWith(d)}},true);
 grid.addEventListener('dblclick',e=>{const c=e.target.closest('.hv-card');if(c&&!e.target.matches('input'))openViewer(c.dataset.id)});
 if(window.T17Keys)window.T17Keys.contextMenu('#hvGrid',e=>{if(!H.active)return null;const c=e.target.closest('.hv-card');
   if(c&&!H.sel.has(c.dataset.id))clickSelect(c.dataset.id,{});
   if(c)setCursor(c.dataset.id);return toMenu(c?cardMenu(c.dataset.id):gridMenu())});
 if(window.T17Keys)window.T17Keys.contextMenu('#hvViewer',()=>H.viewer?toMenu(viewerMenu()):null);
 window.addEventListener('resize',placeRoot);{const ob=document.getElementById('optbar');if(ob&&window.ResizeObserver)new ResizeObserver(placeRoot).observe(ob)}
 bindViewer(r);
 registerKeys();
}
function tab(t){H.tab=t;H.ui.querySelectorAll('[data-htab]').forEach(b=>b.classList.toggle('active',b.dataset.htab===t));H.ui.querySelectorAll('[data-hpane]').forEach(p=>p.hidden=p.dataset.hpane!==t);if(t==='history'){API.sessions().then(s=>{H.sessions=s;renderSessions()});API.cacheInfo().then(c=>H.ui.querySelector('#hvCache').textContent='Ảnh đã quét được giữ trên máy để xem lại khi offline. Đang dùng '+kb(c.bytes)+'.')}}

const ACT={
 async importList(){const list=await API.importList();if(!list)return;const ta=H.ui.querySelector('#hvUrls');const cur=ta.value.split('\n').map(s=>s.trim()).filter(Boolean);ta.value=[...new Set(cur.concat(list))].join('\n');onFormChange({target:ta});countUrls();H.setStatus('Đã nhập '+list.length+' URL')},
 clearUrls(){H.ui.querySelector('#hvUrls').value='';onFormChange({target:H.ui.querySelector('#hvUrls')});countUrls()},
 async saveCfg(){H.cfg=await API.saveConfig(readForm());writeForm();H.setStatus('Đã lưu cấu hình làm mặc định')},
 async exportCfg(){const p=await API.exportConfig(readForm());if(p)H.setStatus('Đã xuất cấu hình: '+p)},
 async importCfg(){const c=await API.importConfig();if(!c)return;H.cfg=c;writeForm();H.setStatus('Đã nhập cấu hình');if(H.state)API.setFilters(c.filters).then(loadState)},
 async pickFolder(){const p=await API.pickFolder(H.cfg.download.root);if(!p)return;H.cfg.download.root=p;writeForm();if(H.state)API.setDownload(H.cfg.download)},
 async openRoot(){if(!H.state)await API.saveConfig(readForm());await API.openRoot()},
 async start(){
  readForm();if(!H.cfg.sources.urls.length){tab('sources');H.setStatus('Hãy nhập ít nhất một URL');return}
  if(H.state&&H.state.summary.images.total&&!confirmNew())return;
  API.saveConfig(H.cfg).catch(()=>{});
  H.images.clear();H.order=[];H.sel.clear();H.ui.querySelector('#hvLog').replaceChildren();H.logSeq=0;cards.clear();
  loadState(await API.start(H.cfg));H.setStatus('Đang quét…');
 },
 async pause(){updateDm(await API.pause())},async resume(){updateDm(await API.resume())},async stop(){updateDm(await API.stop())},async retry(){updateDm(await API.retry())},
 selAll(){visibleIds().forEach(id=>{const im=H.images.get(id);if(im&&im.status==='ready')H.sel.add(id)});refreshSel();H.setStatus('Đã chọn '+H.sel.size+' ảnh')},
 selNone(){H.sel.clear();refreshSel()},
 selInvert(){const vis=visibleIds().filter(id=>(H.images.get(id)||{}).status==='ready');const next=new Set(vis.filter(id=>!H.sel.has(id)));H.sel=next;refreshSel();H.setStatus('Đảo vùng chọn · '+H.sel.size+' ảnh')},
 async hideSel(){await hideIds([...H.sel],true)},
 async undo(){const last=H.undo.pop();if(!last){H.setStatus('Không còn thao tác để hoàn tác');return}await hideIds(last.ids,!last.hidden,true);H.setStatus(last.hidden?'Đã hiện lại '+last.ids.length+' ảnh':'Đã ẩn lại '+last.ids.length+' ảnh')},
 async redo(){const last=H.redo.pop();if(!last)return;await hideIds(last.ids,last.hidden,false,true)},
 view(){const id=H.cursor||[...H.sel][0]||visibleIds()[0];if(id)openViewer(id)},
 togglePanels(){H.ui.classList.toggle('hv-max');H.setStatus(H.ui.classList.contains('hv-max')?'Đã ẩn bảng điều khiển (Tab để hiện lại)':'Đã hiện bảng điều khiển')},
 async dlSel(){const ids=[...H.sel].filter(id=>{const im=H.images.get(id);return im&&im.status==='ready'});if(!ids.length){H.setStatus('Chưa chọn ảnh nào đã quét xong');return}await dl(ids)},
 async dlAll(){await dl('matched')},
 async toStudio(){await sendTo('studio')},async toFocus(){await sendTo('focus')},
 toggleDm(){const d=H.ui.querySelector('#hvDm');d.classList.toggle('collapsed');H.ui.querySelector('#hvLogBtn').classList.toggle('on',!d.classList.contains('collapsed'))},
 async clearCache(){await API.clearCache();H.ui.querySelector('#hvCache').textContent='Đã xóa bộ nhớ đệm.';if(H.state)loadState(await API.state())}
};
function confirmNew(){return window.confirm('Bắt đầu phiên quét mới? Phiên hiện tại vẫn được lưu trong Lịch sử.')}
async function dl(ids){
 readForm();if(!H.cfg.download.root){tab('save');H.setStatus('Hãy chọn thư mục lưu ảnh');return}
 updateDm(await API.download(ids,H.cfg.download));H.setStatus('Đang lưu ảnh vào '+H.cfg.download.root);
 H.ui.querySelector('#hvDm').classList.remove('collapsed');
}
async function sendTo(mode){
 let ids=[...H.sel].filter(id=>(H.images.get(id)||{}).status==='ready');
 if(!ids.length){H.setStatus('Hãy chọn ít nhất một ảnh đã quét xong');return}
 if(mode==='focus')ids=ids.slice(0,1);
 if(ids.length>20){ids=ids.slice(0,20);H.setStatus('Chỉ mở 20 ảnh đầu tiên')}
 const files=[];
 for(const id of ids){try{files.push(await toFile(id))}catch(e){log('error',e.message)}}
 if(!files.length)return;
 if(H.app){await H.app.addFiles(files);H.app.setApp(mode)}
}
async function toFile(id){
 const r=await API.readImage(id);let blob=new Blob([r.data],{type:r.mime});let name=r.name;
 if(!/^image\/(jpeg|png|webp)$/.test(r.mime)){ // Studio reads JPG/PNG/WebP: convert GIF/SVG/AVIF/BMP… to PNG
  const url=URL.createObjectURL(blob);
  try{const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(Error('Không đọc được '+name));i.src=url});
   const w=img.naturalWidth||1024,h=img.naturalHeight||1024,c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);
   blob=await new Promise(res=>c.toBlob(res,'image/png'));name=name.replace(/\.[^.]+$/,'')+'.png'}finally{URL.revokeObjectURL(url)}
 }
 return new File([blob],name,{type:blob.type});
}

/* ---------------- state & gallery ---------------- */
function loadState(st){
 if(!st)return;H.state={summary:st.summary};
 if(st.config){H.cfg=st.config;writeForm()}
 const ids=new Set();
 for(const im of st.images){H.images.set(im.id,im);ids.add(im.id)}
 for(const id of [...H.images.keys()])if(!ids.has(id))H.images.delete(id);
 H.order=st.images.map(i=>i.id);
 for(const id of [...H.sel])if(!H.images.has(id))H.sel.delete(id);
 if(st.log){const box=H.ui.querySelector('#hvLog');box.replaceChildren();H.logSeq=0;st.log.forEach(l=>addLog(l))}
 renderGrid();updateDm(st.summary);
}
let gridTimer=null;
function onEvent(ev){
 if(!H.state)H.state={summary:ev.summary};H.state.summary=ev.summary;
 for(const im of ev.images){if(!H.images.has(im.id))H.order.push(im.id);H.images.set(im.id,im)}
 for(const l of ev.log)addLog(l);
 updateDm(ev.summary);
 if(ev.images.length&&!gridTimer)gridTimer=setTimeout(()=>{gridTimer=null;renderGrid(ev.images.length<200?ev.images.map(i=>i.id):null)},250);
 if(ev.summary.status==='done'&&H.wasBusy)H.setStatus(ev.summary.mode?'':(ev.summary.downloads.total?'Hoàn tất · đã lưu '+ev.summary.downloads.done+' ảnh':'Quét xong · '+ev.summary.images.matched+' ảnh đạt bộ lọc'));
 H.wasBusy=!!ev.summary.mode;
}
function visible(im){
 if(H.view==='hidden')return !!im.hidden;
 if(im.hidden)return false;
 switch(H.view){case 'all':return true;case 'rej':return im.pass===false;case 'err':return im.status==='error';case 'saved':return !!(im.download&&(im.download.status==='done'||im.download.status==='exists'));default:return im.status!=='error'&&im.status!=='skipped'&&im.pass!==false}
}
function sorted(ids){
 if(H.sort==='found')return ids;const im=id=>H.images.get(id);
 const k={px:i=>-(i.width*i.height||0),kb:i=>-(i.bytes||0),name:i=>(i.url||'').split('/').pop().toLowerCase()}[H.sort];
 return ids.slice().sort((a,b)=>{const x=k(im(a)),y=k(im(b));return x<y?-1:x>y?1:0});
}
function visibleIds(){return sorted(H.order.filter(id=>{const im=H.images.get(id);return im&&visible(im)}))}
const cards=new Map();
function card(im){
 let c=cards.get(im.id);
 if(!c){c=document.createElement('div');c.className='hv-card';c.dataset.id=im.id;cards.set(im.id,c)}
 const sig=[im.status,im.sha,im.pass,im.duplicateOf,im.download&&im.download.status,im.cached,im.hidden].join('|');
 if(c.dataset.sig!==sig){
  c.dataset.sig=sig;
  const fname=(im.url.startsWith('data:')?'ảnh nhúng':decodeURIComponentSafe(im.url.split('?')[0].split('/').pop()||im.url))||'ảnh';
  const thumb=im.sha&&im.cached?'<img class="th" loading="lazy" decoding="async" alt="" src="'+esc(API.previewUrl(im.sha))+'">':'<div class="ph">'+(im.status==='error'?'Lỗi: '+esc(im.error):im.status==='skipped'?'Bỏ qua: '+esc(im.error):im.status==='fetching'?'Đang tải…':im.sha?'(đã xóa khỏi bộ nhớ đệm)':'Đang chờ…')+'</div>';
  const b=[];if(im.duplicateOf)b.push('<span class="hv-badge dup">Trùng</span>');if(im.download&&(im.download.status==='done'||im.download.status==='exists'))b.push('<span class="hv-badge ok">Đã lưu</span>');if(im.download&&im.download.status==='error')b.push('<span class="hv-badge err">Lỗi lưu</span>');if(im.download&&(im.download.status==='queued'||im.download.status==='saving'))b.push('<span class="hv-badge">Chờ lưu</span>');if(im.status==='error')b.push('<span class="hv-badge err">Lỗi</span>');
  c.innerHTML='<input type="checkbox" tabindex="-1" aria-label="Chọn ảnh"><div class="tw">'+thumb+'<button class="zoom" tabindex="-1" title="Xem lớn (Space hoặc nhấp đúp)"><svg class="i"><use href="#i-zoomin"/></svg></button></div><div class="hv-badges">'+b.join('')+'</div><div class="meta"><b>'+esc(fname)+'</b><span>'+(im.width?im.width+' × '+im.height:'')+(im.bytes?' · '+kb(im.bytes):'')+(im.ext?' · '+im.ext.toUpperCase():'')+'</span></div>';
  c.title=[im.url.startsWith('data:')?'(ảnh nhúng trong trang)':im.url,im.alt&&'Alt: '+im.alt,'Trang: '+im.pageUrl,(im.reasons||[]).join('; ')].filter(Boolean).join('\n');
  c.classList.toggle('rej',im.pass===false);
 }
 c.classList.toggle('hv-on',H.sel.has(im.id));c.classList.toggle('hv-cur',H.cursor===im.id);c.firstChild.checked=H.sel.has(im.id);
 return c;
}
function decodeURIComponentSafe(s){try{return decodeURIComponent(s)}catch(e){return s}}
function renderGrid(changed){
 const grid=H.ui.querySelector('#hvGrid');
 const ids=visibleIds();
 if(changed&&H.sort==='found'&&H.view==='all'){ // fast path while scanning: append / update only
  for(const id of changed){const im=H.images.get(id);if(!im)continue;const c=card(im);if(!visible(im)){if(c.isConnected)c.remove()}else if(!c.isConnected)grid.append(c)}
  const e=grid.querySelector('.hv-empty');if(e&&ids.length)e.remove();
 }else{
  const frag=document.createDocumentFragment();
  for(const id of ids.slice(0,4000))frag.append(card(H.images.get(id)));
  grid.replaceChildren(frag);
  if(!ids.length){const d=document.createElement('div');d.className='hv-empty';d.innerHTML=H.images.size?'Không có ảnh nào trong mục này. Thử đổi bộ lọc hoặc chọn hiển thị <b>Tất cả ảnh</b>.':'Chưa có ảnh. Nhập URL ở bên trái và bấm <b>Bắt đầu quét</b>.';grid.append(d)}
 }
 counts();
}
function refreshSel(){H.ui.querySelectorAll('.hv-card').forEach(c=>{const on=H.sel.has(c.dataset.id);c.classList.toggle('hv-on',on);c.classList.toggle('hv-cur',H.cursor===c.dataset.id);c.firstChild.checked=on});counts();if(H.viewer)viewerInfo()}
function counts(){
 let match=0,all=0,hid=0;for(const im of H.images.values()){if(im.hidden){hid++;continue}all++;if(im.pass===true&&im.status==='ready')match++}
 H.ui.querySelector('#hvCount').textContent=all+' ảnh · '+match+' đạt lọc · '+H.sel.size+' đã chọn'+(hid?' · '+hid+' đã ẩn':'');
 H.ui.querySelector('#hvDlSel').textContent='Tải ảnh đã chọn ('+H.sel.size+')';H.ui.querySelector('#hvDlAll').textContent='Tải tất cả ảnh đạt ('+match+')';
}
function placeRoot(){ // sit right under the (possibly wrapped) option bar, never over it
 const ob=document.getElementById('optbar'),root=document.getElementById('harvester');if(!ob||!root)return;
 const b=Math.round(ob.getBoundingClientRect().bottom);if(b>0)document.documentElement.style.setProperty('--hv-top',b+'px');
}
function relayout(){placeRoot();counts()}

/* ---------------- download manager ---------------- */
function updateDm(s){
 s=s||(H.state&&H.state.summary);const r=H.ui;
 const status=s?s.status:'idle',busy=!!(s&&s.mode);
 const st=r.querySelector('#hvState');st.textContent=STATUS[status]||status;st.className='hv-stt hv-st-'+status;
 r.querySelector('#hvStart').disabled=busy;r.querySelector('#hvPause').disabled=!busy;
 r.querySelector('#hvResume').disabled=busy||!s||!['paused','stopped','interrupted'].includes(status);
 r.querySelector('#hvStop').disabled=!busy&&status!=='paused';
 r.querySelector('#hvRetry').disabled=busy||!s||!(s.pages.error||s.images.error||s.downloads.error);
 r.querySelector('#hvDlAll').disabled=busy||!s;r.querySelector('#hvDlSel').disabled=busy||!s;
 if(!s)return;
 const bar=(id,done,total)=>{r.querySelector('#'+id).textContent=done+' / '+total;r.querySelector('#'+id+'B').style.width=(total?Math.round(100*done/total):0)+'%'};
 bar('hvPg',s.pages.done+s.pages.error+s.pages.skipped,s.pages.total);
 bar('hvIm',s.images.ready+s.images.error+s.images.skipped,s.images.total);
 bar('hvSv',s.downloads.done+s.downloads.error,s.downloads.total);
 r.querySelector('#hvSpeed').textContent=(busy?kb(s.speed)+'/s · ':'')+kb(s.fetchedBytes)+' đã nhận'+(s.downloads.bytes?' · '+kb(s.downloads.bytes)+' đã lưu':'');
 if(s.pages.error||s.images.error||s.downloads.error)r.querySelector('#hvRetry').title=s.pages.error+' trang, '+s.images.error+' ảnh, '+s.downloads.error+' lần lưu bị lỗi';
}
function addLog(l){
 if(l.n){if(l.n<=(H.logSeq||0))return;H.logSeq=l.n}
 const box=H.ui.querySelector('#hvLog'),d=document.createElement('div');d.className=l.level;
 const t=new Date(l.t);d.innerHTML='<time>'+pad(t.getHours())+':'+pad(t.getMinutes())+':'+pad(t.getSeconds())+'</time>'+esc(l.text);
 box.append(d);while(box.childElementCount>400)box.firstChild.remove();box.scrollTop=box.scrollHeight;
}
function log(level,text){addLog({t:new Date().toISOString(),level,text})}

/* ---------------- history ---------------- */
function renderSessions(){
 const box=H.ui.querySelector('#hvSessions');const cur=H.state&&H.state.summary&&H.state.summary.id;
 if(!H.sessions.length){box.innerHTML='<p class="hv-hint">Chưa có phiên nào.</p>';return}
 box.innerHTML=H.sessions.map(s=>'<div class="hv-sess'+(s.id===cur?' cur':'')+'"><div class="src">'+esc(s.sources.join(', ')||'(không có URL)')+'</div><div class="info"><span class="hv-st-'+esc(s.status)+'">'+esc(STATUS[s.status]||s.status)+'</span> · '+new Date(s.updatedAt||s.createdAt).toLocaleString('vi-VN')+' · '+s.pages+' trang · '+s.images+' ảnh · '+s.saved+' đã lưu</div><div class="hv-row"><button class="hv-btn" data-open="'+esc(s.id)+'">Mở</button>'+(['interrupted','paused','stopped'].includes(s.status)?'<button class="hv-btn pri" data-cont="'+esc(s.id)+'">Tiếp tục quét</button>':'')+'<button class="hv-btn warn" data-del="'+esc(s.id)+'">Xóa</button></div></div>').join('');
 box.querySelectorAll('[data-open],[data-cont]').forEach(b=>b.onclick=async()=>{try{H.images.clear();H.order=[];H.sel.clear();cards.clear();loadState(await API.openSession(b.dataset.open||b.dataset.cont));if(b.dataset.cont)updateDm(await API.resume());renderSessions();H.setStatus('Đã mở phiên đã lưu')}catch(e){log('error',e.message)}});
 box.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!window.confirm('Xóa phiên này khỏi lịch sử? (ảnh đã lưu trên ổ đĩa không bị xóa)'))return;try{H.sessions=await API.deleteSession(b.dataset.del);if(H.state&&H.state.summary.id===b.dataset.del){H.state=null;H.images.clear();H.order=[];cards.clear();renderGrid();updateDm(null)}renderSessions()}catch(e){log('error',e.message)}});
}

/* ---------------- detail dialog ---------------- */
function detail(id){
 const im=H.images.get(id);if(!im)return;const m=document.getElementById('modalBody'),modal=document.getElementById('modal');
 const rows=[['URL ảnh',im.url.startsWith('data:')?'(ảnh nhúng)':im.url],['Trang nguồn',im.pageUrl],['Tiêu đề trang',im.pageTitle],['Alt',im.alt],['Title',im.title],['Tìm thấy qua',im.via],['Kích thước',im.width?im.width+' × '+im.height+' px':''],['Dung lượng',im.bytes?kb(im.bytes):''],['Định dạng',im.ext&&im.ext.toUpperCase()],['SHA-256',im.sha],['Trùng với',im.duplicateOf?'ảnh khác cùng nội dung':''],['Bộ lọc',im.pass===true?'Đạt':im.pass===false?'Không đạt: '+(im.reasons||[]).join('; '):'Chưa xác định'],['Trạng thái',im.error||im.status],['Đã lưu',im.download&&im.download.path?im.download.path+' ('+(im.download.savedLocal||'')+')':''],['Nội dung xung quanh',im.context]].filter(r=>r[1]);
 m.innerHTML='<h2>Chi tiết ảnh</h2><div class="hv-detail"><div>'+(im.sha&&im.cached?'<img alt="" src="'+esc(API.previewUrl(im.sha))+'">':'')+'</div><div><table>'+rows.map(r=>'<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td></tr>').join('')+'</table><div class="hv-row" style="margin-top:12px"><button class="hv-btn" id="hvDStudio">Mở trong Studio</button><button class="hv-btn" id="hvDFocus">Mở trong Sketch Focus</button>'+(im.download&&im.download.path?'<button class="hv-btn" id="hvDShow">Hiện trong thư mục</button>':'')+'</div></div></div>';
 m.parentElement.classList.add('wide');modal.classList.add('on');
 const close=()=>{modal.classList.remove('on');m.parentElement.classList.remove('wide')};
 const go=mode=>async()=>{close();H.sel=new Set([id]);refreshSel();await sendTo(mode)};
 if(im.status==='ready'){m.querySelector('#hvDStudio').onclick=go('studio');m.querySelector('#hvDFocus').onclick=go('focus')}else{m.querySelector('#hvDStudio').disabled=true;m.querySelector('#hvDFocus').disabled=true}
 const sh=m.querySelector('#hvDShow');if(sh)sh.onclick=()=>API.showFile(id).catch(e=>log('error',e.message));
 const obs=new MutationObserver(()=>{if(!modal.classList.contains('on')){m.parentElement.classList.remove('wide');obs.disconnect()}});obs.observe(modal,{attributes:true,attributeFilter:['class']});
}

/* ---------------- selection, thumbnails ---------------- */
function setThumb(px){px=Math.max(110,Math.min(420,px|0));H.ui.querySelector('#hvGrid').style.setProperty('--hv-thumb',px+'px');H.ui.querySelector('#hvThumb').value=px;localStorage.setItem('t17h.thumb',px)}
function setFit(f){H.ui.querySelector('#hvGrid').classList.toggle('cover',f==='cover');H.ui.querySelectorAll('[data-fit]').forEach(b=>b.classList.toggle('on',b.dataset.fit===f));localStorage.setItem('t17h.fit',f)}
function setCursor(id,scroll){H.cursor=id;H.ui.querySelectorAll('.hv-card.hv-cur').forEach(c=>c.classList.remove('hv-cur'));const c=cards.get(id);if(c){c.classList.add('hv-cur');if(scroll)scrollToCard(c)}}
// scroll only the gallery itself (scrollIntoView would also scroll the page and could push the menu bar off screen)
function scrollToCard(c){const g=H.ui.querySelector('#hvGrid'),top=c.offsetTop,bot=top+c.offsetHeight;if(top<g.scrollTop)g.scrollTop=top-8;else if(bot>g.scrollTop+g.clientHeight)g.scrollTop=bot-g.clientHeight+8}
function clickSelect(id,o){
 const vis=visibleIds();
 if(o.range&&H.anchor&&vis.includes(H.anchor)){const a=vis.indexOf(H.anchor),b=vis.indexOf(id);if(!o.toggle)H.sel.clear();for(let i=Math.min(a,b);i<=Math.max(a,b);i++)H.sel.add(vis[i])}
 else if(o.toggle){if(H.sel.has(id))H.sel.delete(id);else H.sel.add(id);H.anchor=id}
 else{H.sel=new Set([id]);H.anchor=id}
 setCursor(id);refreshSel();
}
async function hideIds(ids,hidden,fromUndo,fromRedo){
 ids=ids.filter(id=>H.images.has(id));if(!ids.length){H.setStatus(hidden?'Chưa chọn ảnh nào để ẩn':'');return}
 const r=await API.removeImages(ids,hidden);
 for(const id of ids){const im=H.images.get(id);if(im)im.hidden=hidden}
 if(hidden)for(const id of ids)H.sel.delete(id);
 const entry={ids,hidden};
 if(fromUndo)H.redo.push(entry);else{H.undo.push(entry);if(H.undo.length>50)H.undo.shift();if(!fromRedo)H.redo=[]}
 renderGrid();updateDm(r.summary);
 if(!fromUndo)H.setStatus((hidden?'Đã ẩn ':'Đã hiện lại ')+ids.length+' ảnh khỏi thư viện · Ctrl+Z để hoàn tác (tệp đã lưu không bị xóa)');
}
function moveCursor(dx,dy,extend){
 const vis=visibleIds();if(!vis.length)return;
 let i=vis.indexOf(H.cursor);if(i<0){setCursor(vis[0],true);if(!extend)clickSelect(vis[0],{});return}
 const grid=H.ui.querySelector('#hvGrid'),first=grid.querySelector('.hv-card');
 const cols=first?Math.max(1,Math.round(grid.clientWidth/(first.offsetWidth+10))):1;
 i=Math.max(0,Math.min(vis.length-1,i+dx+dy*cols));
 clickSelect(vis[i],{range:extend});setCursor(vis[i],true);
}

/* ---------------- context menu ---------------- */
const SC=k=>'<kbd>'+k+'</kbd>';
function item(label,act,key,dis){return {label,act,key,dis}}
function cardMenu(id){
 const im=H.images.get(id)||{},n=H.sel.size,ready=im.status==='ready',saved=im.download&&im.download.path;
 return [item('Xem lớn','view','Space',!im.sha),'-',
  item(n>1?'Tải '+n+' ảnh đã chọn':'Tải ảnh này','dlSel','Ctrl+S',!ready),item('Tải tất cả ảnh đạt','dlAll','Ctrl+Shift+S'),'-',
  item('Mở trong Sketch Studio','toStudio','Ctrl+E',!ready),item('Mở trong Sketch Focus','toFocus','Ctrl+Shift+E',!ready),'-',
  item('Hiện trong thư mục','showFile','',!saved),item('Sao chép địa chỉ ảnh','copyUrl','Ctrl+C',im.url&&im.url.startsWith('data:')),item('Sao chép địa chỉ trang','copyPage',''),item('Chi tiết ảnh','detail','Ctrl+I'),'-',
  item('Chọn tất cả','selAll','Ctrl+A'),item('Bỏ chọn','selNone','Ctrl+D'),item('Đảo vùng chọn','selInvert','Ctrl+Shift+I'),'-',
  im.hidden?item('Hiện lại trong thư viện','unhideSel','Delete'):item(n>1?'Ẩn '+n+' ảnh khỏi thư viện':'Ẩn khỏi thư viện','hideSel','Delete')];
}
function gridMenu(){
 return [item('Chọn tất cả','selAll','Ctrl+A'),item('Bỏ chọn','selNone','Ctrl+D'),item('Đảo vùng chọn','selInvert','Ctrl+Shift+I'),'-',
  item('Phóng to ảnh thu nhỏ','thumbIn','Ctrl +'),item('Thu nhỏ ảnh thu nhỏ','thumbOut','Ctrl −'),item('Cỡ mặc định','thumbReset','Ctrl+0'),'-',
  item('Hoàn tác ẩn ảnh','undo','Ctrl+Z',!H.undo.length),item('Ẩn / hiện bảng điều khiển','togglePanels','Tab'),item('Ẩn / hiện nhật ký','toggleDm','Ctrl+L'),item('Bảng phím tắt','help','?')];
}
const MENU_ACT={showFile:()=>API.showFile(H.cursor),copyUrl:()=>copy((H.images.get(H.cursor)||{}).url),copyPage:()=>copy((H.images.get(H.cursor)||{}).pageUrl),detail:()=>detail(H.cursor),
 unhideSel:()=>hideIds([...H.sel].concat(H.cursor?[H.cursor]:[]),false),thumbIn:()=>setThumb(+H.ui.querySelector('#hvThumb').value+40),thumbOut:()=>setThumb(+H.ui.querySelector('#hvThumb').value-40),thumbReset:()=>setThumb(210),help:()=>window.T17Keys.showSheet(),
 vToggle:()=>clickSelect(H.viewer,{toggle:true}),vPrev:()=>viewStep(-1),vNext:()=>viewStep(1),vFit:()=>fitV(),vActual:()=>zoomV(1/V.scale),vClose:()=>closeViewer(),
 vStudio:()=>viewerSend('studio'),vFocus:()=>viewerSend('focus')};
function viewerSend(m){H.sel=new Set([H.viewer]);closeViewer();return sendTo(m)}
// menu item keys show the user's current bindings from the app-wide registry
const KEYOF={view:'hv.view',dlSel:'hv.download',dlAll:'hv.downloadAll',toStudio:'hv.toStudio',toFocus:'hv.toFocus',copyUrl:'hv.copyUrl',detail:'hv.detail',selAll:'hv.selAll',selNone:'hv.selNone',selInvert:'hv.selInvert',
 hideSel:'hv.hide',unhideSel:'hv.hide',thumbIn:'hv.thumbIn',thumbOut:'hv.thumbOut',thumbReset:'hv.thumbReset',undo:'hv.undo',togglePanels:'hv.panels',toggleDm:'hv.log',help:'app.help'};
function toMenu(items){const K=window.T17Keys;return items.map(it=>it==='-'?'-':{label:it.label,key:K&&KEYOF[it.act]?K.label(KEYOF[it.act]):it.key,disabled:!!it.dis,run:()=>run(it.act)})}
function viewerMenu(){const im=H.images.get(H.viewer)||{},ready=im.status==='ready';
 return [item(H.sel.has(H.viewer)?'Bỏ chọn ảnh này':'Chọn ảnh này','vToggle','Enter'),item('Ảnh trước','vPrev','←'),item('Ảnh sau','vNext','→'),'-',
  item('Vừa khung','vFit','Ctrl+0'),item('100%','vActual','Ctrl+1'),'-',item('Mở trong Sketch Studio','vStudio','Ctrl+E',!ready),item('Mở trong Sketch Focus','vFocus','Ctrl+Shift+E',!ready),
  item('Sao chép địa chỉ ảnh','copyUrl','Ctrl+C'),item('Chi tiết ảnh','detail','Ctrl+I'),'-',item('Đóng khung xem','vClose','Esc')]}
function hideMenu(){if(window.T17Menu)window.T17Menu.hide()}
function run(a){const f=ACT[a]||MENU_ACT[a];if(f)Promise.resolve(f()).catch(err=>{log('error',err.message);H.setStatus('Lỗi: '+err.message)})}
async function copy(t){if(!t)return;try{await navigator.clipboard.writeText(t)}catch(e){const ta=document.createElement('textarea');ta.value=t;document.body.append(ta);ta.select();document.execCommand('copy');ta.remove()}H.setStatus('Đã sao chép: '+t.slice(0,120))}

/* ---------------- large viewer (Space / double-click) ---------------- */
const V={scale:1,x:0,y:0,fit:true,drag:null,space:false};
function bindViewer(r){
 const st=r.querySelector('#hvVStage'),img=r.querySelector('#hvVImg');
 r.querySelector('#hvViewer').addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(!b)return;
  ({prev:()=>viewStep(-1),next:()=>viewStep(1),in:()=>zoomV(1.25),out:()=>zoomV(1/1.25),fit:()=>fitV(),actual:()=>zoomV(1/V.scale),sel:()=>{clickSelect(H.viewer,{toggle:true})},studio:()=>{H.sel=new Set([H.viewer]);closeViewer();sendTo('studio')},focus:()=>{H.sel=new Set([H.viewer]);closeViewer();sendTo('focus')},close:closeViewer})[b.dataset.v]()});
 img.addEventListener('load',()=>{V.fit=true;fitV()});
 st.addEventListener('wheel',e=>{e.preventDefault();const rc=st.getBoundingClientRect();zoomV(Math.pow(1.0015,-e.deltaY),e.clientX-rc.left,e.clientY-rc.top)},{passive:false});
 st.addEventListener('pointerdown',e=>{if(e.button!==0&&e.button!==1)return;V.drag={x:e.clientX,y:e.clientY,ox:V.x,oy:V.y};st.setPointerCapture(e.pointerId);st.classList.add('drag')});
 st.addEventListener('pointermove',e=>{if(!V.drag)return;V.x=V.drag.ox+e.clientX-V.drag.x;V.y=V.drag.oy+e.clientY-V.drag.y;V.fit=false;applyV()});
 st.addEventListener('pointerup',()=>{V.drag=null;st.classList.remove('drag')});
 st.addEventListener('dblclick',()=>V.fit?zoomV(1/V.scale):fitV());
 new ResizeObserver(()=>{if(H.viewer&&V.fit)fitV()}).observe(st);
}
function openViewer(id){
 const im=H.images.get(id);if(!im||!im.sha||!im.cached){H.setStatus('Ảnh này chưa có bản xem trước');return}
 H.viewer=id;setCursor(id,true);const r=H.ui;r.querySelector('#hvViewer').hidden=false;
 const img=r.querySelector('#hvVImg');img.src=API.previewUrl(im.sha);if(img.complete&&img.naturalWidth)fitV();
 viewerInfo();
}
function closeViewer(){H.viewer=null;H.ui.querySelector('#hvViewer').hidden=true;H.ui.querySelector('#hvGrid').focus({preventScroll:true})}
function viewStep(d){const vis=visibleIds().filter(id=>{const im=H.images.get(id);return im&&im.sha&&im.cached});const i=vis.indexOf(H.viewer);if(i<0||!vis.length)return;openViewer(vis[(i+d+vis.length)%vis.length])}
function viewerInfo(){
 const im=H.images.get(H.viewer);if(!im)return;const r=H.ui,vis=visibleIds();
 r.querySelector('#hvVName').textContent=decodeURIComponentSafe(im.url.startsWith('data:')?'ảnh nhúng':im.url.split('?')[0].split('/').pop()||'ảnh');
 r.querySelector('#hvVPos').textContent=(vis.indexOf(im.id)+1)+' / '+vis.length+(im.width?' · '+im.width+' × '+im.height+' px':'')+(im.bytes?' · '+kb(im.bytes):'');
 r.querySelector('#hvVSel').classList.toggle('on',H.sel.has(im.id));r.querySelector('#hvVSel').textContent=H.sel.has(im.id)?'Đã chọn':'Chọn';
 r.querySelector('#hvVInfo').innerHTML=[['Ảnh',im.url.startsWith('data:')?'(ảnh nhúng)':im.url],['Trang',im.pageUrl],['Alt',im.alt],['Bộ lọc',im.pass===true?'Đạt':im.pass===false?'Không đạt: '+(im.reasons||[]).join('; '):'Chưa xác định'],['Đã lưu',im.download&&im.download.path]].filter(x=>x[1]).map(x=>'<div><em>'+esc(x[0])+'</em>'+esc(x[1])+'</div>').join('');
}
function fitV(){const st=H.ui.querySelector('#hvVStage'),img=H.ui.querySelector('#hvVImg');if(!img.naturalWidth)return;const s=Math.min((st.clientWidth-40)/img.naturalWidth,(st.clientHeight-40)/img.naturalHeight,1);V.scale=s;V.x=(st.clientWidth-img.naturalWidth*s)/2;V.y=(st.clientHeight-img.naturalHeight*s)/2;V.fit=true;applyV()}
function zoomV(f,cx,cy){const st=H.ui.querySelector('#hvVStage');if(cx==null){cx=st.clientWidth/2;cy=st.clientHeight/2}const ns=Math.max(.05,Math.min(16,V.scale*f));V.x=cx-(cx-V.x)*ns/V.scale;V.y=cy-(cy-V.y)*ns/V.scale;V.scale=ns;V.fit=false;applyV()}
function applyV(){const img=H.ui.querySelector('#hvVImg');img.style.transform='translate('+V.x+'px,'+V.y+'px) scale('+V.scale+')';H.ui.querySelector('#hvVZoom').textContent=Math.round(V.scale*100)+'%'}

/* ---------------- keyboard (Photoshop-style) ---------------- */
/* ---------------- keyboard: Photoshop / Bridge habits, in the app-wide registry (shortcuts.js) ---------------- */
function registerKeys(){
 const K=window.T17Keys;if(!K)return;const G='Image Harvester',GV='Harvester · khung xem lớn';
 K.scope('harvest',{label:'Image Harvester',active:()=>H.active&&!H.viewer});
 K.scope('harvest.viewer',{label:'Harvester · xem lớn',active:()=>H.active&&!!H.viewer});
 const c=(id,label,keys,fn,o)=>Object.assign({id:'hv.'+id,label,group:G,scope:'harvest',keys,run:fn},o||{});
 const v=(id,label,keys,fn,o)=>Object.assign({id:'hv.v.'+id,label,group:GV,scope:'harvest.viewer',keys,run:fn},o||{});
 const ready=()=>!!H.cursor;
 K.registerAll([
  c('start','Bắt đầu quét',['Ctrl+Enter'],()=>run('start'),{input:true,scope:['harvest','harvest.viewer']}),
  c('selAll','Chọn tất cả ảnh đang hiện',['Ctrl+A'],()=>ACT.selAll()),
  c('selNone','Bỏ chọn',['Ctrl+D'],()=>ACT.selNone()),
  c('selInvert','Đảo vùng chọn',['Ctrl+Shift+I'],()=>ACT.selInvert()),
  c('undo','Hoàn tác (ẩn / hiện ảnh)',['Ctrl+Z'],()=>run('undo')),
  c('redo','Làm lại',['Ctrl+Shift+Z','Ctrl+Y'],()=>run('redo')),
  c('download','Tải ảnh đã chọn',['Ctrl+S'],()=>run(H.sel.size?'dlSel':'dlAll')),
  c('downloadAll','Tải tất cả ảnh đạt',['Ctrl+Shift+S'],()=>run('dlAll')),
  c('toStudio','Mở trong Studio',['Ctrl+E'],()=>run('toStudio')),
  c('toFocus','Mở trong Sketch Focus',['Ctrl+Shift+E'],()=>run('toFocus')),
  c('importList','Nhập danh sách URL (TXT/CSV)',['Ctrl+O'],()=>run('importList'),{override:true}),
  c('newSession','Phiên quét mới (về ô URL)',['Ctrl+N'],()=>{tab('sources');const t=H.ui.querySelector('#hvUrls');t.focus({preventScroll:true});t.select()}),
  c('saveTab','Thiết lập lưu tệp',['Ctrl+K'],()=>tab('save')),
  c('filters','Bộ lọc',['Ctrl+F'],()=>{tab('filters');H.ui.querySelector('[data-k="filters.include"]').focus({preventScroll:true})}),
  c('log','Ẩn / hiện nhật ký',['Ctrl+L'],()=>ACT.toggleDm()),
  c('detail','Chi tiết ảnh',['Ctrl+I'],()=>{if(H.cursor)detail(H.cursor)},{enabled:ready}),
  c('copyUrl','Sao chép địa chỉ ảnh',['Ctrl+C'],()=>MENU_ACT.copyUrl(),{enabled:ready}),
  c('pause','Tạm dừng / tiếp tục quét',['Ctrl+P'],()=>{const st=H.state&&H.state.summary;run(st&&st.mode?'pause':'resume')}),
  c('stop','Dừng quét',['Ctrl+.'],()=>run('stop')),
  c('thumbIn','Phóng to ảnh thu nhỏ',['Ctrl+=','Ctrl++'],()=>MENU_ACT.thumbIn(),{repeat:true}),
  c('thumbOut','Thu nhỏ ảnh thu nhỏ',['Ctrl+-'],()=>MENU_ACT.thumbOut(),{repeat:true}),
  c('thumbReset','Cỡ ảnh thu nhỏ mặc định',['Ctrl+0'],()=>MENU_ACT.thumbReset()),
  c('thumbMax','Ảnh thu nhỏ cỡ lớn nhất',['Ctrl+1'],()=>setThumb(420)),
  c('hide','Ẩn ảnh khỏi thư viện (trong mục Đã ẩn: hiện lại)',['Delete','Backspace'],()=>{if(H.view==='hidden')hideIds([...H.sel],false);else ACT.hideSel()}),
  c('view','Xem lớn ảnh đang trỏ',['Space','Enter'],()=>ACT.view()),
  c('escape','Bỏ chọn',['Escape'],()=>ACT.selNone(),{override:true,hidden:true}),
  c('panels','Ẩn / hiện bảng điều khiển',['Tab'],()=>ACT.togglePanels()),
  c('fit','Vừa ô / Lấp đầy ảnh thu nhỏ',['F'],()=>setFit(H.ui.querySelector('#hvGrid').classList.contains('cover')?'contain':'cover')),
  c('left','Di chuyển con trỏ (Shift: mở rộng vùng chọn) ←',['ArrowLeft','Shift+ArrowLeft'],e=>moveCursor(-1,0,!!e.shiftKey),{repeat:true}),
  c('right','Di chuyển con trỏ →',['ArrowRight','Shift+ArrowRight'],e=>moveCursor(1,0,!!e.shiftKey),{repeat:true}),
  c('up','Di chuyển con trỏ ↑',['ArrowUp','Shift+ArrowUp'],e=>moveCursor(0,-1,!!e.shiftKey),{repeat:true}),
  c('down','Di chuyển con trỏ ↓',['ArrowDown','Shift+ArrowDown'],e=>moveCursor(0,1,!!e.shiftKey),{repeat:true}),
  c('home','Về ảnh đầu',['Home','Shift+Home'],e=>{const l=visibleIds();if(l.length){clickSelect(l[0],{range:!!e.shiftKey});setCursor(l[0],true)}}),
  c('end','Đến ảnh cuối',['End','Shift+End'],e=>{const l=visibleIds();if(l.length){clickSelect(l[l.length-1],{range:!!e.shiftKey});setCursor(l[l.length-1],true)}}),
  v('close','Đóng khung xem',['Escape'],()=>closeViewer(),{override:true}),
  v('prev','Ảnh trước',['ArrowLeft'],()=>viewStep(-1),{repeat:true}),
  v('next','Ảnh sau',['ArrowRight','Space'],()=>viewStep(1),{repeat:true}),
  v('zoomIn','Phóng to',['+','='],()=>zoomV(1.25),{repeat:true}),
  v('zoomOut','Thu nhỏ',['-','_'],()=>zoomV(1/1.25),{repeat:true}),
  v('fit','Vừa khung',['Ctrl+0'],()=>fitV()),
  v('actual','100%',['Ctrl+1'],()=>zoomV(1/V.scale)),
  v('toggle','Chọn / bỏ chọn ảnh đang xem',['Enter'],()=>clickSelect(H.viewer,{toggle:true})),
  v('toStudio','Mở ảnh đang xem trong Studio',['Ctrl+E'],()=>viewerSend('studio')),
  v('toFocus','Mở ảnh đang xem trong Sketch Focus',['Ctrl+Shift+E'],()=>viewerSend('focus'))
 ]);
}

window.T17HarvesterUI={init};
})();
