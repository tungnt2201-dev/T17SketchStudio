/* T17 Photo Grade — the look library: film stocks, mechanical cameras, cinema and digital colour.
   Each look is a small recipe read by grade-core.js: channel crosstalk (mix), tone curves, an 8-band
   colour mixer, dye density (saturated colours get darker, as in a print), toning wheels and the camera
   effects that go with it. They were tuned by eye from the published character of each stock; they are
   not measured profiles and are not made or endorsed by the film makers named. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else{root.T17GradeLooks=api;root.T17Grade.addLooks(api.looks)}})(typeof self!=='undefined'?self:this,function(){
'use strict';
const h=(red,orange,yellow,green,aqua,blue,purple,magenta)=>({red,orange,yellow,green,aqua,blue,purple,magenta}),O=[0,0,0];
const w=(s,m,hi,balance)=>({s,m,h:hi,balance:balance||0});
const GROUPS=[
 {id:'neg',label:'Film âm bản màu'},{id:'slide',label:'Film dương bản (slide)'},{id:'bw',label:'Film đen trắng'},
 {id:'camera',label:'Máy cơ và máy film cũ'},{id:'cine',label:'Màu điện ảnh'},{id:'digital',label:'Màu máy số, hiện đại'}];
const looks=[
/* colour negative */
{id:'portra400',group:'neg',label:'Portra 400',desc:'Da ấm và mịn, tương phản nhẹ, xanh lá dịu. Hợp chân dung, đám cưới.',
 mix:[.93,.06,.01,.03,.94,.03,.01,.06,.93],curve:[[0,.035],[.22,.225],[.5,.545],[.78,.82],[1,.975]],r:[[0,0],[.5,.512],[1,1]],b:[[0,.02],[.5,.49],[1,.955]],
 hsl:h([4,-6,2],[2,-2,10],[-8,-14,4],[-16,-28,4],[-8,-22,2],[-10,-18,4],[0,-18,0],[0,-10,0]),sat:.96,density:.03,hiDesat:.2,wheels:w([205,10,0],O,[42,12,0]),fx:{grain:16,grainSize:32}},
{id:'gold200',group:'neg',label:'Gold 200',desc:'Vàng ấm hoài niệm, nắng chiều, màu ảnh gia đình thập niên 90.',
 mix:[.96,.04,0,.02,.96,.02,0,.05,.95],curve:[[0,.03],[.25,.235],[.5,.535],[.8,.845],[1,.985]],r:[[0,.01],[.5,.53],[1,1]],g:[[0,0],[.5,.505],[1,.985]],b:[[0,.015],[.5,.445],[1,.875]],
 hsl:h([4,6,0],[4,8,2],[-6,10,2],[-18,-10,-2],[-12,-14,0],[-10,-10,-4],O,O),sat:1.04,density:.05,hiDesat:.1,wheels:w([30,8,0],O,[46,18,0]),fx:{grain:24,grainSize:40,vignette:8}},
{id:'colorplus200',group:'neg',label:'ColorPlus 200',desc:'Đỏ và vàng nổi, bóng hơi nâu, chất ảnh bình dân ấm cúng.',
 curve:[[0,.045],[.25,.24],[.5,.52],[.8,.83],[1,.97]],r:[[0,.015],[.5,.525],[1,.995]],b:[[0,.03],[.5,.465],[1,.9]],
 hsl:h([6,12,-2],[2,4,0],[-4,4,0],[-10,-18,-4],[0,-20,0],[-6,-14,-6],O,O),sat:.98,density:.06,wheels:w([24,14,0],O,[50,10,0]),fx:{grain:28,grainSize:42,vignette:10}},
{id:'ektar100',group:'neg',label:'Ektar 100',desc:'Rực, nét, tương phản cao, hạt rất mịn. Hợp phong cảnh, đường phố.',
 mix:[1.08,-.05,-.03,-.03,1.06,-.03,-.02,-.05,1.07],curve:[[0,.005],[.22,.185],[.5,.515],[.78,.85],[1,1]],
 hsl:h([2,12,-4],[-2,4,-2],[0,8,0],[4,8,-4],[4,10,-4],[-2,2,-6],O,O),sat:1.05,density:.09,wheels:w([225,8,0],O,[40,6,0]),fx:{grain:8,grainSize:20}},
{id:'superia400',group:'neg',label:'Superia 400',desc:'Xanh lá mát kiểu Nhật, bóng ngả ngọc, da hồng nhẹ.',
 mix:[.97,.03,0,.03,.96,.01,0,.05,.95],curve:[[0,.025],[.25,.225],[.5,.525],[.8,.845],[1,.985]],r:[[0,0],[.5,.488],[1,.99]],g:[[0,.012],[.5,.515],[1,.995]],
 hsl:h([-4,6,0],[-4,-4,2],[6,-4,0],[14,2,0],[6,0,0],[-4,2,-4],O,[0,-6,0]),sat:1,density:.05,wheels:w([168,16,0],O,[60,4,0]),fx:{grain:26,grainSize:40}},
{id:'pro400h',group:'neg',label:'Pro 400H',desc:'Trong trẻo, sáng nhẹ, xanh bạc hà, da mịn. Hợp ảnh ngoài trời, áo dài, cưới.',
 mix:[.94,.05,.01,.03,.93,.04,.02,.06,.92],curve:[[0,.055],[.22,.265],[.5,.585],[.78,.855],[1,.985]],b:[[0,.02],[.5,.51],[1,.985]],
 hsl:h([-2,-14,6],[-2,-12,10],[4,-26,6],[18,-30,10],[4,-18,8],[-12,-14,10],[0,-14,0],[0,-10,0]),sat:.92,hiDesat:.25,wheels:w([172,14,0],O,[195,5,0]),fx:{grain:14,grainSize:30}},
{id:'cine800t',group:'neg',label:'CineStill 800T',desc:'Film đèn tungsten: đêm xanh lạnh, quầng đỏ quanh bóng đèn. Hợp phố đêm, neon.',
 curve:[[0,.03],[.22,.215],[.5,.525],[.8,.85],[1,.985]],r:[[0,0],[.5,.468],[1,.965]],g:[[0,.01],[.5,.502],[1,.985]],b:[[0,.04],[.5,.565],[1,1]],
 hsl:h([0,8,0],[-4,2,0],[-6,-8,0],[14,-14,-2],[4,4,0],[-6,6,0],O,[0,4,0]),sat:1,density:.05,wheels:w([205,22,0],[210,6,0],[48,8,0]),fx:{grain:34,grainSize:44,halation:55,bloom:14}},
{id:'lomo800',group:'neg',label:'Lomo 800',desc:'Màu bão hòa, ngả tím và lục, tối góc rõ. Vui mắt, ngẫu hứng.',
 curve:[[0,.02],[.25,.2],[.5,.52],[.78,.86],[1,1]],r:[[0,.02],[.5,.52],[1,1]],g:[[0,0],[.5,.5],[1,.99]],b:[[0,.05],[.5,.49],[1,.94]],
 hsl:h([0,14,0],[2,8,0],[0,10,0],[12,8,-4],[0,12,-2],[6,12,-6],[8,10,0],[0,10,0]),sat:1.06,density:.08,wheels:w([280,18,0],O,[55,14,0]),fx:{grain:34,grainSize:48,vignette:34}},
/* slide */
{id:'velvia50',group:'slide',label:'Velvia 50',desc:'Cực rực, xanh lá và xanh trời đậm, bóng sâu. Dành cho phong cảnh.',
 mix:[1.14,-.09,-.05,-.06,1.12,-.06,-.03,-.09,1.12],curve:[[0,0],[.2,.13],[.5,.49],[.8,.875],[1,1]],
 hsl:h([2,14,-4],[-2,6,-2],[4,12,0],[6,18,-6],[4,14,-6],[2,6,-12],[6,8,-4],[4,10,0]),sat:1.12,density:.12,wheels:w([285,8,0],O,[45,5,0]),fx:{grain:6,grainSize:18}},
{id:'provia100',group:'slide',label:'Provia 100F',desc:'Trung thực, hơi lạnh, trong và sạch. Dùng được cho hầu hết ảnh.',
 mix:[1.03,-.02,-.01,-.02,1.03,-.01,0,-.02,1.02],curve:[[0,.004],[.22,.19],[.5,.51],[.8,.85],[1,1]],
 hsl:h(O,[-2,-2,2],[0,-2,0],[6,2,0],[2,4,-2],[0,8,-6],O,O),sat:1.02,density:.05,wheels:w([222,9,0],O,[210,3,0]),fx:{grain:7,grainSize:18}},
{id:'kodachrome64',group:'slide',label:'Kodachrome 64',desc:'Đỏ đậm quyền lực, vàng ấm, xanh trời trầm. Màu tạp chí thập niên 60 đến 80.',
 mix:[1.10,-.08,-.02,-.02,1.04,-.02,-.02,.02,1],curve:[[0,.008],[.22,.17],[.5,.495],[.8,.86],[1,.99]],r:[[0,.01],[.5,.515],[1,1]],b:[[0,.01],[.5,.475],[1,.93]],
 hsl:h([4,18,-8],[2,4,-2],[-6,8,0],[-6,-14,-8],[14,-8,-6],[-6,4,-12],[0,-6,-4],[-10,6,-4]),sat:1.02,density:.11,wheels:w([18,9,0],O,[46,10,0]),fx:{grain:10,grainSize:24,vignette:6}},
{id:'ektachrome100',group:'slide',label:'Ektachrome E100',desc:'Xanh dương mát, trắng tinh, màu sạch và hiện đại.',
 mix:[1.03,-.02,-.01,-.02,1.03,-.01,-.01,-.03,1.04],curve:[[0,.004],[.22,.195],[.5,.52],[.8,.86],[1,1]],r:[[0,0],[.5,.492],[1,.99]],b:[[0,.015],[.5,.522],[1,1]],
 hsl:h([0,6,0],[-2,0,2],[2,2,2],[8,2,0],[2,8,-2],[-2,3,-6],O,O),sat:1.03,density:.06,wheels:w([230,12,0],O,[220,4,0]),fx:{grain:7,grainSize:20}},
{id:'crossprocess',group:'slide',label:'Tráng chéo (Cross process)',desc:'Slide tráng bằng thuốc âm bản: tương phản gắt, sáng vàng lục, bóng xanh.',
 curve:[[0,0],[.25,.17],[.5,.52],[.75,.88],[1,1]],r:[[0,0],[.25,.2],[.6,.68],[1,1]],g:[[0,0],[.4,.42],[.7,.78],[1,1]],b:[[0,.14],[.5,.48],[1,.8]],sat:1.05,density:.05,wheels:w([215,14,0],O,[72,16,0]),fx:{grain:22,grainSize:36,vignette:22}},
/* black and white */
{id:'trix400',group:'bw',label:'Tri-X 400',desc:'Đen trắng báo chí kinh điển: tương phản mạnh, hạt rõ.',mono:[.30,.56,.14],curve:[[0,.01],[.2,.14],[.5,.52],[.8,.88],[1,1]],fx:{grain:48,grainSize:46,vignette:8}},
{id:'hp5',group:'bw',label:'HP5 Plus',desc:'Mềm hơn Tri-X, nhiều tông xám, đa dụng.',mono:[.27,.60,.13],curve:[[0,.03],[.22,.205],[.5,.525],[.8,.835],[1,.985]],fx:{grain:36,grainSize:42}},
{id:'tmax100',group:'bw',label:'T-Max 100',desc:'Mịn, nét, chuyển tông liền mạch. Hợp kiến trúc, tĩnh vật.',mono:[.24,.64,.12],curve:[[0,.006],[.22,.185],[.5,.51],[.8,.85],[1,1]],fx:{grain:9,grainSize:18}},
{id:'delta3200',group:'bw',label:'Delta 3200',desc:'Hạt lớn, tối và gai góc. Hợp sân khấu, ban đêm.',mono:[.34,.52,.14],curve:[[0,.045],[.22,.19],[.5,.53],[.8,.86],[1,.98]],fx:{grain:78,grainSize:72,vignette:16}},
{id:'redfilter',group:'bw',label:'Đen trắng · kính lọc đỏ',desc:'Trời xanh thành đen, mây trắng nổi, da sáng. Kịch tính.',mono:[.92,.14,-.06],curve:[[0,0],[.22,.155],[.5,.49],[.8,.87],[1,1]],fx:{grain:24,grainSize:36,vignette:12}},
{id:'selenium',group:'bw',label:'Nhuộm selen',desc:'Đen trắng ngả tím than trong vùng tối, kiểu ảnh in buồng tối.',mono:[.28,.59,.13],curve:[[0,.012],[.2,.155],[.5,.51],[.8,.86],[1,.99]],wheels:w([275,26,0],[270,8,0],[50,5,0]),fx:{grain:20,grainSize:34}},
{id:'sepia',group:'bw',label:'Nâu sepia xưa',desc:'Ảnh thẻ cũ, nâu ấm, phai nhẹ.',mono:[.30,.57,.13],curve:[[0,.08],[.25,.26],[.5,.53],[.8,.82],[1,.95]],wheels:w([28,62,0],[34,58,0],[42,46,0]),fx:{grain:28,grainSize:44,vignette:26,dust:14}},
/* cameras */
{id:'rangefinder',group:'camera',label:'Máy rangefinder cơ',desc:'Máy cơ thập niên 60, ống kính cổ: tương phản vừa, màu trầm ấm, tối góc nhẹ.',
 mix:[.97,.03,0,.02,.97,.01,.01,.04,.95],curve:[[0,.03],[.22,.2],[.5,.51],[.8,.83],[1,.975]],r:[[0,.005],[.5,.51],[1,.995]],b:[[0,.02],[.5,.48],[1,.94]],
 hsl:h([4,4,-4],[2,-2,0],[-4,-8,0],[-10,-24,-6],[0,-18,-4],[-6,-14,-6],O,O),sat:.92,density:.07,wheels:w([38,10,0],O,[46,9,0]),fx:{grain:24,grainSize:38,vignette:22,bloom:10,fringe:12}},
{id:'slr70',group:'camera',label:'SLR cơ thập niên 70',desc:'Nâu cam, bóng nhấc lên, màu ấm cũ của album gia đình.',
 curve:[[0,.075],[.25,.265],[.5,.525],[.8,.815],[1,.955]],r:[[0,.02],[.5,.535],[1,1]],g:[[0,.005],[.5,.5],[1,.97]],b:[[0,.02],[.5,.44],[1,.84]],
 hsl:h([8,2,-2],[4,4,0],[-10,0,0],[-22,-26,-2],[-10,-32,0],[-14,-32,-2],O,O),sat:.92,density:.04,wheels:w([26,16,0],O,[42,14,0]),fx:{grain:32,grainSize:46,vignette:18,bloom:12,dust:8}},
{id:'compact90',group:'camera',label:'Máy du lịch 90s',desc:'Máy compact đèn flash: rực, tương phản, có ngày tháng cam ở góc.',
 curve:[[0,.012],[.22,.19],[.5,.545],[.78,.88],[1,1]],r:[[0,0],[.5,.51],[1,1]],g:[[0,.008],[.5,.505],[1,.99]],b:[[0,.02],[.5,.49],[1,.95]],
 hsl:h([2,10,0],[0,4,2],[0,4,0],[6,-2,-2],[0,2,0],[-4,6,-4],O,O),sat:1.03,density:.05,wheels:w([185,10,0],O,[48,8,0]),fx:{grain:30,grainSize:42,vignette:24},stamp:true},
{id:'lca',group:'camera',label:'Lomo LC-A',desc:'Tối góc sâu, màu đậm, tương phản cao, ống kính rẻ có viền màu.',
 curve:[[0,.005],[.25,.18],[.5,.53],[.78,.885],[1,1]],r:[[0,0],[.45,.46],[1,1]],g:[[0,0],[.5,.515],[1,1]],b:[[0,.05],[.5,.48],[1,.92]],
 hsl:h([2,16,0],[2,8,0],[4,10,0],[8,8,-4],[0,14,-4],[2,16,-8],O,O),sat:1.08,density:.08,wheels:w([205,16,0],O,[56,12,0]),fx:{grain:28,grainSize:44,vignette:62,fringe:45}},
{id:'toycam',group:'camera',label:'Máy nhựa Holga',desc:'Mềm nét, tối góc nặng, lọt sáng ngẫu nhiên. Mơ màng.',
 curve:[[0,.04],[.25,.21],[.5,.51],[.8,.83],[1,.97]],r:[[0,.01],[.5,.515],[1,.99]],b:[[0,.05],[.5,.47],[1,.89]],
 hsl:h(O,[2,0,0],[-4,0,0],[-6,-12,0],[0,-8,0],[0,-6,0],O,O),sat:.98,density:.05,wheels:w([255,10,0],O,[48,12,0]),fx:{grain:38,grainSize:58,vignette:74,bloom:26,leak:38,fringe:70,dust:10}},
{id:'instant',group:'camera',label:'Ảnh lấy liền',desc:'Kiểu Polaroid: bóng nhạt ngả xanh, sáng kem, màu phai dịu.',
 mix:[.91,.07,.02,.05,.90,.05,.04,.08,.88],curve:[[0,.095],[.22,.26],[.5,.555],[.8,.835],[1,.955]],r:[[0,.005],[.5,.515],[1,.995]],g:[[0,.015],[.5,.51],[1,.98]],b:[[0,.05],[.5,.495],[1,.89]],
 hsl:h([2,-6,2],[2,-4,2],[-4,-14,0],[0,-28,0],[0,-18,0],[-10,-18,2],O,O),sat:.88,hiDesat:.1,wheels:w([192,20,0],O,[46,16,0]),fx:{grain:18,grainSize:52,vignette:24,bloom:22}},
{id:'expired',group:'camera',label:'Film hết hạn',desc:'Phai, ám hồng tím, lọt sáng, bụi. Không cuộn nào giống cuộn nào.',
 curve:[[0,.12],[.25,.29],[.5,.53],[.8,.79],[1,.92]],r:[[0,.05],[.5,.545],[1,.985]],g:[[0,0],[.5,.47],[1,.945]],b:[[0,.06],[.5,.5],[1,.89]],
 hsl:h(O,O,[-6,-16,0],[-14,-34,0],[0,-26,0],[8,-22,0],O,O),sat:.84,wheels:w([315,16,0],O,[38,18,0]),fx:{grain:52,grainSize:58,vignette:18,leak:46,dust:34}},
/* cinema */
{id:'tealorange',group:'cine',label:'Teal & Orange',desc:'Bóng xanh ngọc, da cam: màu phim hành động.',
 curve:[[0,.012],[.22,.185],[.5,.505],[.8,.85],[1,.99]],hsl:h([10,2,0],[0,10,2],[-14,-4,0],[36,-34,-6],[4,4,-4],[-28,-2,-6],[-30,-30,0],[14,-24,0]),sat:.98,density:.06,wheels:w([192,40,0],[190,6,0],[34,24,0]),fx:{grain:10,grainSize:28,vignette:12}},
{id:'cinedusk',group:'cine',label:'Hoàng hôn điện ảnh',desc:'Nắng mật ong, bóng tím xanh, sáng tỏa mềm.',
 curve:[[0,.03],[.22,.21],[.5,.525],[.8,.845],[1,.985]],r:[[0,0],[.5,.53],[1,1]],b:[[0,.03],[.5,.47],[1,.86]],hsl:h([6,6,0],[2,10,4],[-10,8,2],[-20,-22,-4],[0,-20,0],[-4,-8,-4],O,O),sat:1.02,density:.05,wheels:w([245,24,0],O,[38,30,0]),fx:{grain:12,grainSize:30,bloom:24,halation:14,vignette:12}},
{id:'neonnight',group:'cine',label:'Đêm neon',desc:'Tím hồng và xanh ngọc, bóng sâu. Hợp phố đêm, quán bar.',
 curve:[[0,.012],[.22,.17],[.5,.5],[.78,.85],[1,1]],r:[[0,.01],[.5,.51],[1,1]],g:[[0,0],[.5,.468],[1,.955]],b:[[0,.05],[.5,.545],[1,1]],hsl:h([-12,12,0],[-14,4,0],[-18,-14,0],[34,-14,-6],[4,16,0],[6,14,-2],[8,14,0],[0,16,2]),sat:1.06,density:.06,wheels:w([248,30,0],[300,6,0],[325,9,0]),fx:{grain:20,grainSize:36,halation:30,bloom:22,vignette:20}},
{id:'bleach',group:'cine',label:'Bỏ tẩy (Bleach bypass)',desc:'Bạc màu, tương phản gắt, lạnh. Kiểu phim chiến tranh.',
 curve:[[0,0],[.22,.125],[.5,.49],[.78,.87],[1,1]],sat:.46,density:.08,wheels:w([212,12,0],O,[55,5,0]),fx:{grain:30,grainSize:40,vignette:14}},
{id:'hkfilm',group:'cine',label:'Phim Hồng Kông 90s',desc:'Lục đèn huỳnh quang, đỏ sâu, không khí Vương Gia Vệ.',
 curve:[[0,.02],[.22,.18],[.5,.495],[.8,.83],[1,.97]],r:[[0,.01],[.5,.505],[1,.985]],g:[[0,.02],[.5,.52],[1,.975]],b:[[0,.02],[.5,.43],[1,.83]],hsl:h([4,18,-6],[-2,10,-2],[10,8,0],[8,2,-6],[-6,8,-4],[-20,-10,-6],O,[-10,8,0]),sat:1,density:.09,wheels:w([152,20,0],[95,6,0],[52,16,0]),fx:{grain:34,grainSize:44,halation:26,bloom:12,vignette:24}},
/* digital */
{id:'classicchrome',group:'digital',label:'Classic Chrome',desc:'Màu trầm, trời ngả ngọc, tương phản tài liệu. Kiểu Fujifilm.',
 curve:[[0,.01],[.22,.18],[.5,.5],[.8,.84],[1,.985]],hsl:h([4,-10,-6],[4,-14,-2],[-6,-22,-4],[-8,-32,-8],[4,-18,-6],[-14,-12,-10],[0,-24,0],[0,-20,0]),sat:.9,density:.06,wheels:w([205,8,0],O,[42,6,0]),fx:{grain:8,grainSize:24}},
{id:'classicneg',group:'digital',label:'Classic Neg',desc:'Bóng ngả lục, da hồng, độ tương phản màu cao. Kiểu Fujifilm.',
 curve:[[0,.02],[.22,.18],[.5,.505],[.78,.85],[1,.98]],r:[[0,0],[.5,.5],[1,1]],hsl:h([-4,4,-6],[-6,-6,2],[-4,-20,-2],[16,-22,-6],[8,-10,-6],[-10,-6,-8],O,O),sat:.95,density:.07,wheels:w([160,18,0],O,[24,8,0]),fx:{grain:14,grainSize:30}},
{id:'mattefade',group:'digital',label:'Mờ phai (Matte)',desc:'Đen nhấc lên thành xám, màu dịu, hợp ảnh cà phê, đời thường.',
 curve:[[0,.105],[.22,.25],[.5,.515],[.8,.81],[1,.945]],hsl:h(O,[0,-4,2],[-4,-18,0],[-4,-30,0],[0,-18,0],[-8,-18,0],O,O),sat:.88,wheels:w([222,12,0],O,[40,9,0]),fx:{grain:12,grainSize:32}},
{id:'cleanbright',group:'digital',label:'Trong sáng',desc:'Sáng, sạch, da hồng nhẹ. Hợp đồ ăn, sản phẩm, em bé.',
 curve:[[0,.02],[.2,.255],[.5,.6],[.8,.885],[1,1]],hsl:h([0,-4,4],[-2,-8,10],[0,-10,6],[4,-14,6],[0,-6,4],[-4,-4,4],O,O),sat:.98,hiDesat:.15,wheels:w(O,O,[205,3,0]),fx:{}},
{id:'forest',group:'digital',label:'Rừng xanh trầm',desc:'Xanh lá đậm ngả rêu, sáng ấm. Hợp cây cối, dã ngoại.',
 curve:[[0,.03],[.22,.18],[.5,.485],[.8,.82],[1,.97]],hsl:h([4,4,0],[2,2,0],[-8,-18,-4],[10,-26,-16],[4,-20,-8],[-10,-22,-6],O,O),sat:.95,density:.06,wheels:w([165,14,0],O,[45,12,0]),fx:{grain:12,grainSize:30,vignette:18}}
];
for(const k of looks)k.fx=Object.assign({},k.fx);
return {GROUPS,looks};
});
