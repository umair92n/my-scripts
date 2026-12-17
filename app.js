(function () {
"use strict";

/* ============================================================
   MULTI-SITE FALLBACK CONFIGURATION
   ============================================================ */
var BASE_URL_LIST = [
  "https://vegamovies31.co.in/",
  "https://vegamovies2.com/",
  "https://vegamovies3.com/",
  "https://vegamovies.com/",
  "https://vegamovies.pics/"
];

var WORKER_LIST = [
  "https://restless-glitter-f6c4.dktczn.workers.dev/?url=",
  "https://dry-bush-87cf.umair92n.workers.dev/?url="
];

var LICENSED_HOST = "cineflixtheme.blogspot.com";

var ACTIVE_BASE_INDEX = 0;
var BASE_URL = BASE_URL_LIST[0];
/* ============================================================ */

/* ===== LICENSE CHECK (LAYER 2) ===== */
(function(){
  var host = (location.hostname || "").toLowerCase();
  var stem = LICENSED_HOST.replace(/\.blogspot\.[a-z.]+$/i, "");
  var isLicensed = (host === LICENSED_HOST) || 
                   (host.indexOf(stem + ".blogspot.") === 0) ||
                   (host === "www." + LICENSED_HOST);
  if (!isLicensed) {
    document.body.innerHTML = "<div style='padding:40px;color:#f00;font-family:monospace;text-align:center;min-height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column'><h1>⛔ UNAUTHORIZED</h1><p style='color:#fff'>Theme licensed to cineflixtheme.blogspot.com only.</p><p style='color:#666;font-size:12px'>Detected: " + host + "</p></div>";
    throw new Error("blocked: " + host);
  }
})();

/* ===== RESTORE LAST WORKING BASE ===== */
(function restoreActiveBase(){
  try {
    var saved = sessionStorage.getItem("cfm_active_base");
    if (saved !== null) {
      var idx = parseInt(saved, 10);
      if (!isNaN(idx) && idx >= 0 && idx < BASE_URL_LIST.length) {
        ACTIVE_BASE_INDEX = idx;
        BASE_URL = BASE_URL_LIST[idx];
        console.log("[BASE_URL restored]", BASE_URL);
      }
    }
  } catch(_) {}
})();

/* ===== STATE ===== */
var currentPage = 1, currentCategory = "", isLoading = false, hasMore = true;
var originalMetaTags = {}, loadedUrls = new Set(), totalLoaded = 0;
var currentPermalink = "";

/* ===== DOM REFS ===== */
var moviesGrid = document.getElementById("moviesGrid");
var loader = document.getElementById("loadingIndicator");
var tabs = document.querySelectorAll(".tab");
var modal = document.getElementById("movieModal");
var modalTitle = document.getElementById("modalTitle");
var modalContent = document.getElementById("modalContent");
var preloader = document.getElementById("preloader");
var breadcrumb = document.getElementById("breadcrumb");
var pageTitle = document.getElementById("pageTitle");

function killPreloader(){
  if(preloader && preloader.style.display !== "none"){
    preloader.style.opacity = "0";
    preloader.style.display = "none";
  }
}
killPreloader();
setTimeout(killPreloader, 500);
setTimeout(killPreloader, 1000);
setTimeout(killPreloader, 2000);

/* ============================================================
   CORE FETCH: Multi-site + Multi-worker fallback
   ============================================================ */
async function fetchWithFallback(pathOrUrl, isFullUrl) {
  var lastErr;
  var path = pathOrUrl;

  if (isFullUrl) {
    try {
      var u = new URL(pathOrUrl);
      path = u.pathname + u.search;
    } catch(_) { path = pathOrUrl; }
  }

  var baseOrder = [];
  for (var b = 0; b < BASE_URL_LIST.length; b++) {
    baseOrder.push((ACTIVE_BASE_INDEX + b) % BASE_URL_LIST.length);
  }

  for (var k = 0; k < baseOrder.length; k++) {
    var idx = baseOrder[k];
    var base = BASE_URL_LIST[idx].replace(/\/+$/, "");
    var fullUrl = base + path;
    var baseFailed = false;

    for (var i = 0; i < WORKER_LIST.length; i++) {
      var workerBase = WORKER_LIST[i];
      try {
        var proxyUrl = workerBase + encodeURIComponent(fullUrl);
        var controller = new AbortController();
        var timeoutId = setTimeout(function(){ controller.abort(); }, 15000);
        var res = await fetch(proxyUrl, {
          headers: { "Accept": "text/html,application/json,*/*" },
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!res.ok) throw new Error("HTTP " + res.status);
        var text = await res.text();
        if (!text || text.length < 30) throw new Error("Empty response");

        /* Success! Switch active base if changed */
        if (ACTIVE_BASE_INDEX !== idx) {
          console.log("[BASE_URL switched]", BASE_URL, "->", BASE_URL_LIST[idx]);
          ACTIVE_BASE_INDEX = idx;
          BASE_URL = BASE_URL_LIST[idx];
          try { sessionStorage.setItem("cfm_active_base", idx); } catch(_) {}
        }

        /* Handle JSON wrapper from worker */
        try {
          var json = JSON.parse(text);
          if (json.html) return json.html;
          if (json.body) return json.body;
          if (json.content) return json.content;
        } catch (_) {}
        return text;
      } catch (err) {
        lastErr = err;
        console.warn("[fetch failed]", base, "|", workerBase, "|", err.message);
      }
    }
  }
  throw lastErr || new Error("All base URLs and workers failed");
}

/* ===== CLEAN TITLE ===== */
function cleanTitle(raw){
  if(!raw) return "";
  return raw.replace(/^\s*\d{3,}\s+/, "").trim();
}

/* ===== TITLE FROM SLUG ===== */
function slugToTitle(slug){
  if(!slug) return "";
  return slug
    .replace(/\.html?$/i,"")
    .split("-")
    .map(function(w){ return w ? (w.charAt(0).toUpperCase() + w.slice(1)) : ""; })
    .join(" ")
    .replace(/\s+/g," ")
    .trim();
}

/* ===== SESSION STORAGE for title persistence ===== */
var TITLE_KEY = "cfm_post_title";
function saveTitle(slug, title){
  try {
    var store = JSON.parse(sessionStorage.getItem(TITLE_KEY) || "{}");
    store[slug] = cleanTitle(title);
    sessionStorage.setItem(TITLE_KEY, JSON.stringify(store));
  } catch(_) {}
}
function readSavedTitle(slug){
  try {
    var store = JSON.parse(sessionStorage.getItem(TITLE_KEY) || "{}");
    return store[slug] || "";
  } catch(_) { return ""; }
}

function storeOriginalMetaTags() {
  originalMetaTags = {
    title: document.title,
    description: (document.querySelector('meta[name="description"]')||{}).content,
    ogTitle: (document.querySelector('meta[property="og:title"]')||{}).content,
    ogDescription: (document.querySelector('meta[property="og:description"]')||{}).content,
    ogUrl: (document.querySelector('meta[property="og:url"]')||{}).content,
    ogImage: (document.querySelector('meta[property="og:image"]')||{}).content
  };
}
function restoreOriginalMetaTags() {
  if (!originalMetaTags.title) return;
  document.title = originalMetaTags.title;
  var set = function(sel,val){ var el=document.querySelector(sel); if(el&&val) el.content=val; };
  set('meta[name="description"]', originalMetaTags.description);
  set('meta[property="og:title"]', originalMetaTags.ogTitle);
  set('meta[property="og:description"]', originalMetaTags.ogDescription);
  set('meta[property="og:url"]', originalMetaTags.ogUrl);
  set('meta[property="og:image"]', originalMetaTags.ogImage);
}

function updateMetaTags(data, isRefreshFromSlug) {
  if (data.title && !isRefreshFromSlug) {
    document.title = cleanTitle(data.title);
  }
  var set = function(sel,val){ var el=document.querySelector(sel); if(el&&val) el.content=val; };
  set('meta[name="description"]', data.description);
  set('meta[property="og:title"]', data.ogTitle || data.title);
  set('meta[property="og:description"]', data.ogDescription || data.description);
  set('meta[property="og:url"]', data.ogUrl);
  set('meta[property="og:image"]', data.ogImage);
}

function extractMetaData(doc) {
  var meta = { title: doc.title };
  var m = function(p){ var el=doc.querySelector('meta[property="'+p+'"]'); return el?el.content:null; };
  meta.ogTitle = m("og:title") || meta.title;
  meta.ogDescription = m("og:description");
  meta.ogImage = m("og:image");
  meta.ogUrl = m("og:url");
  var d = doc.querySelector('meta[name="description"]');
  meta.description = d ? d.content : null;
  return meta;
}

function slugFromUrl(url) {
  try {
    var path = url.split("?")[0].split("#")[0].replace(/\/+$/, "");
    var parts = path.split("/");
    var last = parts[parts.length - 1] || "";
    last = last.replace(/\.html?$/i, "");
    var idx = parts.length - 1;
    while ((!last || /^page$|^index$/i.test(last)) && idx > 0) {
      idx--;
      last = (parts[idx] || "").replace(/\.html?$/i, "");
    }
    last = decodeURIComponent(last);
    last = last.toLowerCase().replace(/[^a-z0-9\-_. ]+/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^[-_]+|[-_]+$/g, "");
    return last;
  } catch (_) { return ""; }
}
function buildPermalinkHref(sourceUrl) {
  var slug = slugFromUrl(sourceUrl);
  if (!slug) slug = "post";
  return "/" + slug + ".html";
}
function resolveSourceUrlFromSlug(slug) {
  if (!slug) return "";
  if (/^https?:\/\//i.test(slug)) return slug;
  return BASE_URL.replace(/\/+$/, "") + "/" + slug + ".html";
}
function getCurrentSlug() {
  var path = window.location.pathname || "";
  var m = path.match(/\/([^\/]+?)\.html?$/i);
  if (m) return m[1];
  return "";
}

/* ===== PATH-BASED CATEGORY DETECT ===== */
function getCategoryFromPath() {
  var pathname = window.location.pathname || "/";
  var m = pathname.match(/^\/([a-z0-9\-]+)\/?$/i);
  if (!m) return "";
  var seg = m[1].toLowerCase();
  if (seg === "p" || seg === "search" || seg === "feeds" || seg === "s" || seg === "page" || seg === "category") return "";
  return seg;
}
function getCategoryTabLabel(cat) {
  if (!cat) return "Latest Releases";
  var t = document.querySelector('.tab[data-category="' + cat + '"]');
  return t ? t.textContent.trim() : cat.replace(/-/g, " ");
}

function updatePageTitle(title) { if(!pageTitle) return; var h1=pageTitle.querySelector("h1"); if(h1) h1.textContent=title||"Latest Releases"; }
function updateBreadcrumb(cat) {
  if(!breadcrumb) return;
  if(cat) breadcrumb.innerHTML = '<a href="/">Home</a> <span>›</span> <span>'+cat.replace(/-/g," ")+'</span>';
  else breadcrumb.innerHTML = '<a href="/">Home</a>';
}
function renderSkeletons(count) {
  if(!moviesGrid) return;
  moviesGrid.innerHTML = "";
  for(var i=0;i<count;i++){ var s=document.createElement("div"); s.className="skeleton"; moviesGrid.appendChild(s); }
}
function buildPageUrl(page, category) {
  var base = BASE_URL.replace(/\/$/, "");
  if(category) return page<=1 ? base+"/"+category+"/" : base+"/"+category+"/page/"+page+"/";
  return page<=1 ? base+"/" : base+"/page/"+page+"/";
}

function createCard(item) {
  try {
    var titleAnchor = item.querySelector("a[title]") || item.querySelector("h2 a") || item.querySelector("a");
    if(!titleAnchor) return null;
    var link = titleAnchor.getAttribute("href") || "";
    if(!link) return null;
    if(link.indexOf("/")===0) link = BASE_URL.replace(/\/$/,"") + link;
    try { link = new URL(link, BASE_URL).href; } catch(_) {}
    if(loadedUrls.has(link)) return null;
    loadedUrls.add(link);
    var title = cleanTitle((titleAnchor.getAttribute("title") || titleAnchor.textContent || "").trim());
    var img = item.querySelector("img");
    var poster = img ? (img.getAttribute("data-src") || img.getAttribute("src") || "") : "";
    if(poster.indexOf("//")===0) poster = "https:" + poster;
    else if(poster.indexOf("/")===0) poster = BASE_URL.replace(/\/$/,"") + poster;
    if(!poster) poster = "https://via.placeholder.com/300x450/111/333?text=No+Poster";
    /* ===== REAL DATE EXTRACTION ===== */
    var metaSpan = item.querySelector(".entry-meta .date") 
                || item.querySelector(".date") 
                || item.querySelector("time") 
                || item.querySelector(".post-date");
    var dateText = metaSpan ? metaSpan.textContent.trim() : "";
    if(!dateText){
      var dateMatch = item.innerHTML.match(/(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})/i);
      dateText = dateMatch ? dateMatch[1] : "";
    }
    if(!dateText) dateText = "Recently Added";
    var card = document.createElement("div");
    card.className = "movie-card";
    var permalinkHref = buildPermalinkHref(link);
    var anchor = document.createElement("a");
    anchor.href = permalinkHref;
    anchor.setAttribute("data-url", link);
    anchor.setAttribute("data-title", title);
    anchor.style.display = "block";
    anchor.style.color = "inherit";
    anchor.innerHTML = '<div class="poster-box"><img src="' + poster + '" alt="' +
      title.replace(/"/g,"&quot;") +
      '" loading="lazy" /><div class="play-btn"><i class="fas fa-play"></i></div><div class="card-overlay"><div class="movie-date"><i class="fas fa-calendar-alt"></i> ' +
      dateText + '</div><div class="movie-title">' + title + '</div></div></div>';
    anchor.addEventListener("click", function(e) {
      if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      currentPermalink = window.location.href;
      saveTitle(slugFromUrl(link), title);
      try { history.pushState({ post: link, title: title, permalink: permalinkHref }, title || "Movie", permalinkHref); } catch(_) {}
      openModal(link, title, false);
    });
    card.appendChild(anchor);
    return card;
  } catch(e) { console.error("[createCard]", e); return null; }
}

function extractItems(doc) {
  var patterns = [".post.entry","article.post",".entry-card",".grid article",".movies-grid article",".movie-item",".item",".post","article"];
  for(var i=0;i<patterns.length;i++){ var items=doc.querySelectorAll(patterns[i]); if(items.length>0) return items; }
  return [];
}

async function loadMovies() {
  if(isLoading || !hasMore) return;
  isLoading = true;
  if(loader) loader.style.display="block";
  try {
    var target = buildPageUrl(currentPage, currentCategory);
    var html = await fetchWithFallback(target, true);
    var doc = new DOMParser().parseFromString(html,"text/html");
    var items = extractItems(doc);
    if(currentPage===1) moviesGrid.innerHTML="";
    if(items.length===0){
      hasMore=false;
      if(currentPage===1){ moviesGrid.innerHTML="<p style='color:#ff6b6b;text-align:center;grid-column:1/-1;padding:30px'>No content found.</p>"; }
      else { var end=document.createElement("div"); end.style.cssText="grid-column:1/-1;padding:20px;text-align:center;color:#666;font-size:13px"; end.textContent="— End of list —"; moviesGrid.appendChild(end); }
      return;
    }
    var added=0;
    items.forEach(function(item){ var card=createCard(item); if(card){ moviesGrid.appendChild(card); added++; totalLoaded++; } });
    if(added===0 && currentPage>1){
      hasMore=false;
      var end2=document.createElement("div"); end2.style.cssText="grid-column:1/-1;padding:20px;text-align:center;color:#666;font-size:13px"; end2.textContent="— End of list —"; moviesGrid.appendChild(end2);
      return;
    }
    currentPage++;
  } catch(err) {
    console.error("[loadMovies]", err);
    if(currentPage>1) hasMore=false;
    if(currentPage===1 && moviesGrid){
      moviesGrid.innerHTML="<div style='grid-column:1/-1;padding:30px;text-align:center;color:#ff6b6b;font-size:14px'>❌ Failed to fetch content.<br><small style='color:#aaa'>"+(err.message||"Unknown error")+"</small></div>";
    }
  } finally {
    isLoading = false;
    if(loader) loader.style.display="none";
  }
}

function resetAndLoad() {
  currentPage = 1; hasMore = true; totalLoaded = 0; loadedUrls.clear();
  moviesGrid.innerHTML = ""; renderSkeletons(8); loadMovies();
}

async function openModal(targetUrl, title, updateUrl) {
  if (updateUrl === undefined) updateUrl = true;
  modal.classList.add("show");
  document.body.style.overflow = "hidden";
  modalTitle.textContent = cleanTitle(title) || "Loading...";
  modalContent.innerHTML = "<p style='color:#aaa'>Loading details...</p>";
  try {
    var html = await fetchWithFallback(targetUrl, true);
    var doc = new DOMParser().parseFromString(html,"text/html");
    var meta = extractMetaData(doc);
    updateMetaTags(meta, false);
    if (updateUrl) {
      currentPermalink = window.location.href;
      var permalinkHref = buildPermalinkHref(targetUrl);
      try { window.history.pushState({ post: targetUrl, title: title, permalink: permalinkHref }, "", permalinkHref); } catch(_) {}
    }
    var contentEl = doc.querySelector(".entry-content") || doc.querySelector(".post-content") || doc.querySelector("article .content") || doc.querySelector("article") || doc.querySelector("main");
    var bodyHtml = contentEl ? contentEl.innerHTML : "<p>No content available.</p>";
    var container = document.createElement("div");
    container.innerHTML = bodyHtml;
    container.querySelectorAll("img").forEach(function(img){
      var s = img.getAttribute("src") || img.getAttribute("data-src") || "";
      if(s.indexOf("//")===0) img.src="https:"+s;
      else if(s.indexOf("/")===0) img.src=BASE_URL.replace(/\/$/,"")+s;
    });
    container.querySelectorAll("a").forEach(function(a){
      try {
        var href = a.getAttribute("href") || "";
        if(!href) return;
        var isInternal = href.indexOf(BASE_URL)===0 || href.indexOf("/")===0 || href.indexOf("veqamovies")!==-1;
        if(!isInternal){ a.target="_blank"; a.rel="noopener noreferrer"; return; }
        if(href.indexOf("nexdrive")!==-1){
          a.classList.add("nx-download-btn");
          a.setAttribute("data-url", href);
          a.removeAttribute("target"); a.removeAttribute("rel");
          a.href = "javascript:void(0)";
        } else {
          a.removeAttribute("target"); a.removeAttribute("rel");
        }
      } catch(_){}
    });
    modalContent.innerHTML = container.innerHTML;
    modalContent.querySelectorAll("a.nx-download-btn").forEach(function(a){
      a.addEventListener("click", function(e){ e.preventDefault(); openNexdrivePopup(a.dataset.url); });
    });
  } catch(err) {
    console.error("[openModal]", err);
    modalContent.innerHTML = "<p style='color:#ff6b6b'>Failed to load details. " + (err.message||"") + "</p>";
  }
}

function closeModal() {
  modal.classList.remove("show");
  document.body.style.overflow = "";
  restoreOriginalMetaTags();
  if (currentPermalink) {
    try { window.history.pushState({}, "", currentPermalink); } catch(_) {}
    currentPermalink = "";
  } else {
    if (getCurrentSlug()) { try { window.history.pushState({}, "", "/"); } catch(_) {} }
  }
}

function setupEvents() {
  tabs.forEach(function(tab){
    tab.addEventListener("click", function(){
      tabs.forEach(function(t){ t.classList.remove("active"); });
      this.classList.add("active");
      currentCategory = this.dataset.category || "";
      updatePageTitle(this.textContent.trim());
      updateBreadcrumb(currentCategory);
      try {
        var newPath = currentCategory ? "/" + currentCategory + "/" : "/";
        history.pushState({ category: currentCategory }, "", newPath);
      } catch(_) {}
      resetAndLoad();
    });
  });
  var closeBtn = document.getElementById("closeModal");
  if(closeBtn) closeBtn.addEventListener("click", closeModal);
  modal.addEventListener("click", function(e){ if(e.target===modal) closeModal(); });
  window.addEventListener("keydown", function(e){
    if(e.key==="Escape" && modal.classList.contains("show")) closeModal();
  });
  window.addEventListener("popstate", function(ev) {
    var state = ev.state || {};
    var slug = getCurrentSlug();
    var pathCat = getCategoryFromPath();
    var params = new URLSearchParams(window.location.search);
    var cat = pathCat || params.get("category") || "";
    if (slug) {
      var sourceUrl = state.post || resolveSourceUrlFromSlug(slug);
      var titleToUse = state.title || readSavedTitle(slug) || slugToTitle(slug);
      openModal(sourceUrl, titleToUse, false);
      return;
    }
    if(modal.classList.contains("show")) {
      modal.classList.remove("show");
      document.body.style.overflow = "";
      restoreOriginalMetaTags();
    }
    currentPermalink = "";
    currentCategory = cat || (state.category || "");
    tabs.forEach(function(t) { t.classList.toggle("active", (t.dataset.category || "") === currentCategory); });
    updatePageTitle(currentCategory ? getCategoryTabLabel(currentCategory) : "Latest Releases");
    updateBreadcrumb(currentCategory);
    resetAndLoad();
  });
}

function setupInfiniteScroll() {
  var ticking = false;
  window.addEventListener("scroll", function(){
    if(ticking) return;
    ticking = true;
    requestAnimationFrame(function(){
      var scrollTop = window.scrollY || document.documentElement.scrollTop;
      var winHeight = window.innerHeight;
      var docHeight = document.documentElement.scrollHeight;
      if(docHeight - (scrollTop + winHeight) < 600){
        if(!isLoading && hasMore) loadMovies();
      }
      ticking = false;
    });
  }, { passive: true });
  if(loader && "IntersectionObserver" in window){
    var observer = new IntersectionObserver(function(entries){
      if(entries[0].isIntersecting && !isLoading && hasMore) loadMovies();
    }, { rootMargin: "400px" });
    observer.observe(loader);
  }
}

function handleURLParams() {
  var params = new URLSearchParams(window.location.search);
  var postParam = params.get("post");
  var pathCat = getCategoryFromPath();
  var cat = pathCat || params.get("category") || "";

  if (postParam) {
    var savedTitle = readSavedTitle(slugFromUrl(postParam));
    openModal(postParam, savedTitle || slugToTitle(slugFromUrl(postParam)), false);
    return;
  }
  var bloggerPost = document.getElementById("bloggerPostPermalink");
  if (bloggerPost && bloggerPost.getAttribute("data-post-url")) {
    var nativeUrl = bloggerPost.getAttribute("data-post-url");
    var nativeTitle = cleanTitle(bloggerPost.getAttribute("data-post-title") || "Movie Details");
    var slugForStore = slugFromUrl(nativeUrl) || getCurrentSlug();
    if (slugForStore) saveTitle(slugForStore, nativeTitle);
    var postBody = bloggerPost.querySelector(".post-body-content");
    if (postBody) {
      var modalBody = document.getElementById("modalContent");
      var modalTitleEl = document.getElementById("modalTitle");
      if (modalTitleEl) modalTitleEl.textContent = nativeTitle;
      if (modalBody) modalBody.innerHTML = postBody.innerHTML;
      modal.classList.add("show");
      document.body.style.overflow = "hidden";
      return;
    }
  }
  var slug = getCurrentSlug();
  if (slug && !/^\d{4}\/\d{2}\//.test(window.location.pathname)) {
    var sourceUrl = resolveSourceUrlFromSlug(slug);
    var savedTitle = readSavedTitle(slug);
    var titleToUse = savedTitle || slugToTitle(slug);
    openModal(sourceUrl, titleToUse, false);
    return;
  }
  if(cat){
    currentCategory = cat;
    tabs.forEach(function(t){
      t.classList.remove("active");
      if(t.dataset.category===cat) t.classList.add("active");
    });
    updatePageTitle(getCategoryTabLabel(cat));
    updateBreadcrumb(cat);
  }
  renderSkeletons(8);
  loadMovies();
}

document.addEventListener("DOMContentLoaded", function(){
  setTimeout(killPreloader, 600);
  storeOriginalMetaTags();
  setupEvents();
  handleURLParams();
  setupInfiniteScroll();
});

/* ============================================================
   BLOCK 2: BRAND NAME REPLACEMENT
   ============================================================ */
function replaceVegamoviesText() {
  var siteName = 'My Movies Pro';
  var contentAreas = ['.entry-content', '#modalContent', '#directPostContent', '.modal-body'];
  contentAreas.forEach(function(selector){
    document.querySelectorAll(selector).forEach(function(area){
      area.querySelectorAll('span, p, div, li, td, strong, b, i, em').forEach(function(el){ replaceTextInNode(el, siteName); });
    });
  });
}
function replaceTextInNode(element, siteName) {
  var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null, false);
  var node;
  while(node = walker.nextNode()){
    var newText = node.textContent;
    newText = newText.replace(/My Movies Pro\.select/gi, siteName);
    newText = newText.replace(/vegamovies\.select/gi, siteName);
    newText = newText.replace(/https:\/\/vegamovies\.select/gi, siteName);
    newText = newText.replace(/https:\/\/My Movies Pro\.select/gi, siteName);
    newText = newText.replace(/\bvegamovies\b/gi, siteName);
    if(newText !== node.textContent) node.textContent = newText;
  }
}
new MutationObserver(function(){ setTimeout(replaceVegamoviesText, 500); }).observe(document.body, { childList: true, subtree: true });
window.replaceVegamovies = replaceVegamoviesText;
document.addEventListener('DOMContentLoaded', replaceVegamoviesText);
setTimeout(replaceVegamoviesText, 300);

/* ============================================================
   BLOCK 3: NEXDRIVE DOWNLOAD POPUP
   ============================================================ */
function closeNx(){
  document.getElementById("nxPopup").classList.add("hidden");
  document.getElementById("nxContent").innerHTML = "Loading...";
}
async function openNexdrivePopup(url){
  try {
    var popup = document.getElementById("nxPopup");
    var contentBox = document.getElementById("nxContent");
    popup.classList.remove("hidden");
    contentBox.innerHTML = "Loading download links...";
    var api = "https://dry-bush-87cf.umair92n.workers.dev/?url=" + encodeURIComponent(url);
    var res = await fetch(api);
    var raw = await res.text();
    var data;
    try { data = JSON.parse(raw); } catch(e) { data = { html: raw }; }
    if(!data.html) throw new Error("No HTML returned");
    var temp = document.createElement("div");
    temp.innerHTML = data.html;
    var content = temp.querySelector(".card") || temp.querySelector(".entry-content") || temp;
    content.querySelectorAll("a").forEach(function(a){
      if(a.href && a.href.indexOf("fast-dl")!==-1){
        a.href = "https://dry-bush-87cf.umair92n.workers.dev/?url=" + encodeURIComponent(a.href);
        a.target = "_blank";
      } else { a.remove(); }
    });
    contentBox.innerHTML = content.innerHTML || "No links found.";
  } catch(err) {
    console.error("[openNexdrivePopup]", err);
    document.getElementById("nxContent").innerText = "❌ Download links load nahi ho paye — " + (err.message||"");
  }
}

/* Make functions globally accessible for inline onclick handlers */
window.closeNx = closeNx;
window.openNexdrivePopup = openNexdrivePopup;

})();
