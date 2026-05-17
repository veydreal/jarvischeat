(function(){
if(localStorage.getItem('nvp')==='1')return;

var engelZamani = localStorage.getItem('novaEngel');
if(engelZamani){
    var kalanSure = 3600000 - (Date.now() - parseInt(engelZamani));
    if(kalanSure>0){
        var dk = Math.floor(kalanSure/60000);
        var sn = Math.floor((kalanSure%60000)/1000);
        document.body.innerHTML = `
        <style>
        body{background:#0a0f1e;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;font-family:'Segoe UI',Arial,sans-serif}
        .engel-kutu{background:rgba(30,10,10,0.95);border:1px solid rgba(255,60,60,0.6);padding:45px 35px;text-align:center;border-radius:14px;color:#ff5555;max-width:420px}
        .engel-icon{font-size:55px;margin-bottom:18px}
        .engel-baslik{font-size:20px;font-weight:700;margin-bottom:10px}
        .engel-mesaj{font-size:14px;color:#cc6666;margin-bottom:20px}
        .engel-detay{font-size:11px;color:#994444;line-height:1.8;background:rgba(0,0,0,0.3);padding:12px;border-radius:8px}
        </style>
        <div class="engel-kutu">
        <div class="engel-icon">&#9888;</div>
        <div class="engel-baslik">Erişim Engellendi</div>
        <div class="engel-mesaj">Çok fazla doğrulama isteği gönderildi</div>
        <div class="engel-detay">
        <b>Sebep:</b> DDoS koruması<br>
        <b>IP durumu:</b> 1 saat engellendi<br>
        <b>Kalan süre:</b> ${dk} dakika ${sn} saniye<br><br>
        Lütfen daha sonra tekrar deneyin
        </div>
        </div>`;
        return;
    }else{
        localStorage.removeItem('novaEngel');
    }
}

var tiklamalar = 0;
var analizBasladi = false;

var analiz = {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    language: navigator.language,
    screenSize: screen.width+'x'+screen.height,
    colorDepth: screen.colorDepth,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    cores: navigator.hardwareConcurrency||'bilinmiyor',
    memory: navigator.deviceMemory||'bilinmiyor',
    touchScreen: navigator.maxTouchPoints>0,
    mouseHareket: 0,
    klavyeBasildi: false,
    sayfadaGecenSure: 0,
    scrollYapildi: false
};

document.addEventListener('mousemove',function(){analiz.mouseHareket++});
document.addEventListener('keydown',function(){analiz.klavyeBasildi=true});
document.addEventListener('scroll',function(){analiz.scrollYapildi=true});
setInterval(function(){analiz.sayfadaGecenSure++},1000);

function novaAnaliz(){
    var ua = navigator.userAgent.toLowerCase();
    var botUA = [
        'headless','phantom','selenium','puppeteer','playwright',
        'googlebot','bingbot','yandexbot','baiduspider',
        'facebookexternalhit','twitterbot','rogerbot','linkedinbot',
        'embedly','quora','showyoubot','outbrain','pinterest',
        'redditbot','applebot','whatsapp','flipboard','tumblr',
        'semrush','ahrefsbot','mj12bot','dotbot','gigabot','bot',
        'crawler','spider','scraper','wget','curl','python','java'
    ];
    
    for(var i=0;i<botUA.length;i++){
        if(ua.indexOf(botUA[i])!==-1){
            return {guvenli:false, sebep:'Bot tarayıcı tespit edildi: '+botUA[i]};
        }
    }
    
    if(navigator.webdriver===true){
        return {guvenli:false, sebep:'Headless browser tespit edildi'};
    }
    
    if(!navigator.language||navigator.language===''){
        return {guvenli:false, sebep:'Dil verisi bulunamadı'};
    }
    
    if(screen.width<200||screen.height<200||screen.width>10000){
        return {guvenli:false, sebep:'Anormal ekran boyutu tespit edildi'};
    }
    
    if(!navigator.hardwareConcurrency||navigator.hardwareConcurrency<1){
        return {guvenli:false, sebep:'JS motoru anormal'};
    }
    
    if(analiz.mouseHareket<3&&!('ontouchstart' in window)){
        return {guvenli:false, sebep:'Fare hareketi algılanmadı'};
    }
    
    if(analiz.sayfadaGecenSure<1){
        return {guvenli:false, sebep:'Çok hızlı etkileşim algılandı'};
    }
    
    return {guvenli:true, sebep:''};
}

function ddosEngelle(){
    localStorage.setItem('novaEngel',Date.now().toString());
    document.getElementById('novaWrap').innerHTML = `
    <style>
    #novaWrap{position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(10,15,30,0.96);display:flex;justify-content:center;align-items:center;z-index:999999;font-family:'Segoe UI',Arial,sans-serif}
    .engel-kutu{background:rgba(30,10,10,0.95);border:1px solid rgba(255,60,60,0.6);padding:45px 35px;text-align:center;border-radius:14px;color:#ff5555;max-width:420px}
    .engel-icon{font-size:55px;margin-bottom:18px}
    .engel-baslik{font-size:20px;font-weight:700;margin-bottom:10px}
    .engel-mesaj{font-size:14px;color:#cc6666;margin-bottom:20px}
    .engel-detay{font-size:11px;color:#994444;line-height:1.8;background:rgba(0,0,0,0.3);padding:12px;border-radius:8px}
    </style>
    <div class="engel-kutu">
    <div class="engel-icon">&#9888;</div>
    <div class="engel-baslik">Erişim Engellendi</div>
    <div class="engel-mesaj">30 doğrulama isteği aşıldı</div>
    <div class="engel-detay">
    <b>Sebep:</b> DDoS koruması<br>
    <b>IP durumu:</b> 1 saat engellendi<br>
    <b>Kalan süre:</b> 60 dakika 0 saniye<br><br>
    Lütfen 1 saat sonra tekrar deneyin
    </div>
    </div>`;
}

var d = document.createElement('div');
d.id = 'novaWrap';
d.innerHTML = `
<style>
#novaWrap{position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(10,15,30,0.88);display:flex;justify-content:center;align-items:center;z-index:999999;font-family:'Segoe UI',Arial,sans-serif;flex-direction:column;gap:10px}
#novaCard{background:rgba(18,24,42,0.95);border:1px solid rgba(0,180,255,0.25);border-radius:12px;width:360px;overflow:hidden}
#novaTop{display:flex;align-items:center;gap:10px;padding:18px 22px;border-bottom:1px solid rgba(0,180,255,0.12)}
#novaTop .shield{width:26px;height:26px;color:#00b4ff}
#novaTop span{color:#d0d8f0;font-size:14px;font-weight:500;letter-spacing:0.5px}
#novaMid{padding:24px 22px}
#novaCheck{background:rgba(25,34,58,0.8);border:2px solid rgba(0,180,255,0.2);border-radius:6px;width:100%;height:70px;cursor:pointer;transition:all 0.25s;display:flex;align-items:center;padding:0 18px;gap:14px}
#novaCheck:hover{border-color:rgba(0,180,255,0.5);background:rgba(0,180,255,0.04)}
#novaCheckBox{width:26px;height:26px;border:2px solid rgba(0,180,255,0.45);border-radius:4px;flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all 0.3s}
#novaCheckText{color:#bcc8e0;font-size:13px;text-align:left;line-height:1.4}
#novaCheckText small{display:block;color:#5e7299;font-size:10px;margin-top:2px}
#novaSpinner{display:none;width:22px;height:22px;border:2px solid rgba(0,180,255,0.12);border-top:2px solid #00b4ff;border-radius:50%;animation:novaSpin 0.7s linear infinite}
@keyframes novaSpin{to{transform:rotate(360deg)}}
#novaTick{display:none;color:#00b4ff;font-size:16px;font-weight:bold}
#novaStatus{font-size:11px;margin-top:12px;min-height:16px;text-align:center}
#novaBot{background:rgba(15,20,35,0.6);padding:10px 22px;display:flex;justify-content:space-between;align-items:center;border-top:1px solid rgba(0,180,255,0.08)}
#novaBot span{color:#4a5f82;font-size:10px}
#novaBot a{color:#00b4ff;font-size:10px;text-decoration:none;opacity:0.6}
#novaPass{display:none;width:360px;background:rgba(18,24,42,0.95);color:#00b4ff;border:1px solid rgba(0,180,255,0.35);padding:14px;font-size:14px;font-weight:500;border-radius:8px;cursor:pointer;transition:all 0.25s;letter-spacing:0.5px}
#novaPass:hover{background:rgba(0,180,255,0.08);border-color:#00b4ff}
#novaPass.show{display:block;animation:novaIn 0.3s ease}
@keyframes novaIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
#novaCheck.done{border-color:rgba(0,180,255,0.5);pointer-events:none}
#novaCheck.done #novaCheckBox{background:rgba(0,180,255,0.12);border-color:#00b4ff}
#novaCheck.done #novaTick{display:block}
</style>

<div id="novaCard">
<div id="novaTop">
<svg class="shield" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>
<span>Nova Protection</span>
</div>
<div id="novaMid">
<div id="novaCheck" onclick="window._novaKontrol()">
<div id="novaCheckBox">
<span id="novaSpinner"></span>
<span id="novaTick">&#10003;</span>
</div>
<div id="novaCheckText">Bot değilim<span id="novaStatus"></span><small>Doğrulamak için tıklayın</small></div>
</div>
</div>
<div id="novaBot">
<span>Nova Güvenlik Katmanı</span>
<a href="#">v2.0</a>
</div>
</div>
<button id="novaPass" onclick="document.getElementById('novaWrap').remove()">Siteye Devam Et</button>`;
document.body.appendChild(d);

window._novaKontrol = function(){
    tiklamalar++;
    
    if(tiklamalar>=30){
        ddosEngelle();
        return;
    }
    
    if(analizBasladi)return;
    analizBasladi = true;
    
    var c = document.getElementById('novaCheck');
    var s = document.getElementById('novaSpinner');
    var t = document.getElementById('novaTick');
    var st = document.getElementById('novaStatus');
    var b = document.getElementById('novaPass');

    s.style.display = 'block';
    st.innerHTML = '';
    st.style.color = '#00b4ff';
    c.style.pointerEvents = 'none';

    setTimeout(function(){
        var sonuc = novaAnaliz();
        
        if(sonuc.guvenli){
            s.style.display = 'none';
            t.style.display = 'block';
            c.classList.add('done');
            st.innerHTML = 'Doğrulama başarılı';
            st.style.color = '#00cc88';
            b.classList.add('show');
            localStorage.setItem('nvp','1');
        }else{
            s.style.display = 'none';
            st.innerHTML = sonuc.sebep;
            st.style.color = '#ff5555';
            c.style.pointerEvents = 'auto';
            analizBasladi = false;
            
            setTimeout(function(){
                st.innerHTML = '';
            },2000);
        }
    },2200);
};
})();
