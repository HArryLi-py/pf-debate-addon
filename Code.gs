// PF Debate — Google Docs bound script.
/* ============================== MENU + SIDEBAR ============================== */
function onOpen(e) {
  var zh=false;
  try { zh=getSettings().language==='zh'; } catch(e) {}
  DocumentApp.getUi().createAddonMenu()
    .addItem(zh?'打开侧边栏':'Open sidebar', 'showSidebar')
    .addSeparator()
    .addItem(zh?'标题（居中加粗下划线）':'Title selection (centered bold underline)', 'applyTitle')
    .addItem(zh?'灰块（居中灰字下划线）':'Block selection (centered gray underline)', 'applyBlocks')
    .addItem(zh?'正文（13 磅左对齐）':'Normal text (13pt no bold no underline)', 'applyNormal')
    .addToUi();
}
function onInstall(e) { onOpen(e); }

function showSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('Sidebar')
    .setTitle('PF Debate')
    .setSandboxMode(HtmlService.SandboxMode.IFRAME);
  DocumentApp.getUi().showSidebar(html);
}

/* Open a separate modeless dialog for document chat.
   Stays open alongside the main sidebar — non-blocking. */
function showChatDialog() {
  var html = HtmlService.createHtmlOutputFromFile('Chat')
    .setTitle(local_('PF Debate · Chat','PF Debate · 聊天'))
    .setWidth(400).setHeight(560)
    .setSandboxMode(HtmlService.SandboxMode.IFRAME);
  DocumentApp.getUi().showModelessDialog(html, local_('PF Debate · Chat','PF Debate · 聊天'));
}

/* ====================== SELF-TEST (sidebar calls on load) ================= */
function ping() {
  var d = DocumentApp.getActiveDocument();
  return local_('Ready · ', '已连接 · ') + d.getName();
}


function getRoundId() {
  var lock = LockService.getDocumentLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getDocumentProperties();
    var code = props.getProperty('pf_invite');
    if (!code) { code = Utilities.getUuid(); props.setProperty('pf_invite', code); }
    return code;
  } finally { lock.releaseLock(); }
}
function local_(en,zh) { return getSettings().language === 'zh' ? zh : en; }
/* ====================== SETTINGS ==========================================
   cardDestination: 'tab' (evidence cards tab) or 'append' (current doc bottom)
   language: 'zh' or 'en' */
var SETTINGS_KEY = 'pf_settings';
function getSettings() {
  var s = PropertiesService.getUserProperties().getProperty(SETTINGS_KEY);
  return s ? JSON.parse(s) : { cardDestination: 'tab', language: 'en', titleSize: 27, blockSize: 24 };
}
function setSettings(settings) {
  ['titleSize','blockSize'].forEach(function(k) {
    if (!Number.isInteger(settings[k]) || settings[k]<1 || settings[k]>400)
      throw Error(local_('Choose a size between 1 and 400.', '字号范围为 1 到 400。'));
  });
  if (!['tab','append'].includes(settings.cardDestination) || !['en','zh'].includes(settings.language)) throw Error('Invalid settings');
  PropertiesService.getUserProperties().setProperty(SETTINGS_KEY, JSON.stringify(settings));
  return 'saved';
}

/* ====================== PHASE 2: CHAT IDENTITY ============================
   Each user gets a persistent display name (UserProperties) for the chat.
   Generated on first use; editable from the sidebar. */
var MY_NAME_KEY = 'pf_my_name';
function getMyName() {
  var p = PropertiesService.getUserProperties();
  var n = p.getProperty(MY_NAME_KEY);
  if (n) return n;
  n = 'Debater-' + Math.random().toString(36).slice(2, 6);
  p.setProperty(MY_NAME_KEY, n);
  return n;
}
function setMyName(name) {
  PropertiesService.getUserProperties().setProperty(MY_NAME_KEY, name || 'Debater');
  return 'saved';
}

function applyTitle(){ return formatParagraphs_('HEADING1', getSettings().titleSize || 27, true, true, '#000000'); }
function applyBlocks(){ return formatParagraphs_('HEADING2', getSettings().blockSize || 24, false, true, '#666666'); }
function applyNormal(){ return formatParagraphs_('NORMAL', 13, false, false, '#000000'); }
function formatParagraphs_(heading, size, bold, underline, color) {
  var doc=DocumentApp.getActiveDocument(), paras=_targetParagraphs(doc);
  if (!paras.length) throw Error(local_('Select text or place the cursor in a paragraph.', '请选中文字或将光标放在段落内。'));
  paras.forEach(function(p){
    p.setHeading(DocumentApp.ParagraphHeading[heading]);
    p.setAlignment(heading==='NORMAL' ? DocumentApp.HorizontalAlignment.LEFT : DocumentApp.HorizontalAlignment.CENTER);
    p.editAsText().setFontSize(size).setBold(bold).setUnderline(underline).setForegroundColor(color);
  });
  return local_('Formatted paragraphs: ', '已设置段落数：') + paras.length;
}

/** Paragraph/List-Item containers of the selection; falls back to the cursor's. */
function _targetParagraphs(doc) {
  var paras = [];
  var seen = [];
  var add = function (p) { if (p && seen.indexOf(p) === -1) { seen.push(p); paras.push(p); } };
  var walk = function (el) {
    var cur = el;
    while (cur) {
      var tp = cur.getType();
      if (tp === DocumentApp.ElementType.PARAGRAPH || tp === DocumentApp.ElementType.LIST_ITEM) { add(cur); return; }
      cur = cur.getParent ? cur.getParent() : null;
    }
  };
  var sel = doc.getSelection();
  if (sel) sel.getRangeElements().forEach(function (re) { walk(re.getElement()); });
  if (!paras.length) { var c = doc.getCursor(); if (c) walk(c.getElement()); }
  return paras;
}

var EV_TAB_NAME = 'evidence cards';
var CARD_COUNT_KEY = 'pf_card_count';

function generateCard(form) {
  var lock=LockService.getDocumentLock();
  lock.waitLock(15000);
  try { return appendCard_(form); } finally { lock.releaseLock(); }
}
function appendCard_(form) {
  if (!form || !form.title || !form.citation || !form.quote) {
    throw Error(local_('Title, citation and quote are required.', '请填写标题、来源和引文。'));
  }
  var doc = DocumentApp.getActiveDocument();
  var settings = getSettings();
  var editUrl = 'https://docs.google.com/document/d/' + doc.getId() + '/edit';

  // Determine where to put the card
  var targetBody, evTab = null, targetLabel;
  if (settings.cardDestination === 'append') {
    evTab = doc.getActiveTab();
    targetBody = evTab.asDocumentTab().getBody();
    targetLabel = local_('current tab','当前标签页底部');
  } else {
    evTab = _findEvidenceTab(doc);
    if (!evTab) {
      throw new Error(local_('Create an evidence cards tab or choose Current tab in Settings.','没找到名为 "evidence cards" 的标签页。请在 Doc 左下角标签栏点 ＋ 新建一个标签页，名字填 "evidence cards"，或者在设置里改成"当前标签页底部"。'));
    }
    try { targetBody = evTab.asDocumentTab().getBody(); } catch (e) { throw new Error(local_('Cannot read evidence cards: ','无法读取 evidence cards 标签页：') + e.message); }
    targetLabel = 'evidence cards';
  }

  // increment card counter
  var props = PropertiesService.getDocumentProperties();
  var previous=Number(props.getProperty(CARD_COUNT_KEY)||0);
  var titles=targetBody.getText().match(/^card [0-9]+:/gmi)||[];
  titles.forEach(function(x){ previous=Math.max(previous,parseInt(x.slice(5),10)); });
  var n=previous+1;
  props.setProperty(CARD_COUNT_KEY, String(n));

  // append the card
  targetBody.appendParagraph('');
  var head = targetBody.appendParagraph('card ' + n + ': ' + form.title);
  head.setHeading(DocumentApp.ParagraphHeading.HEADING2);
  head.editAsText().setFontSize(24).setBold(true).setUnderline(true).setForegroundColor('#000000');
  targetBody.appendParagraph(form.citation).editAsText().setFontSize(12);
  var quotePara = targetBody.appendParagraph(form.quote);
  var qt = quotePara.editAsText();
  qt.setFontSize(9);
  var highlightFound = false;
  if (form.highlight) {
    var idx = form.quote.indexOf(form.highlight);
    if (idx >= 0) {
      var end = idx + form.highlight.length;
      var hlColor = form.highlightColor || '#FFF3A0';
      qt.setFontSize(idx, end - 1, 20)
        .setBold(idx, end - 1, true)
        .setUnderline(idx, end - 1, true)
        .setBackgroundColor(idx, end - 1, hlColor);
      highlightFound = true;
    }
  }

  var tab = evTab.asDocumentTab();
  var link = editUrl + '?tab=' + encodeURIComponent(evTab.getId());
  var note = '';
  try {
    var bookmark = tab.addBookmark(tab.newPosition(head.editAsText(), 0));
    link += '#bookmark=' + encodeURIComponent(bookmark.getId());
  } catch (err) {
    note = local_(' Bookmark unavailable. Link opens the tab.', ' 无法添加书签，链接将打开标签页。');
  }
  try { insertLink_(doc, 'card ' + n, link); }
  catch (e) { note=local_(' Card saved, link failed: ', ' 卡片已保存，插入链接失败：')+e.message; }
  if (form.highlight && !highlightFound) note+=local_(' Highlight not found in quote.', ' 未找到高亮文字。');
  return 'Card '+n+' ✓ '+targetLabel+note;
}
function _findEvidenceTab(doc) {
  var queue=doc.getTabs().slice();
  while(queue.length){
    var tab=queue.shift();
    if(tab.getTitle().trim().toLowerCase()===EV_TAB_NAME) return tab;
    queue=queue.concat(tab.getChildTabs());
  }
  return null;
}
function insertLink_(doc, label, url) {
  var cursor=doc.getCursor();
  var text=cursor && cursor.insertText(label);
  if(!text) text=doc.getActiveTab().asDocumentTab().getBody().appendParagraph(label).editAsText();
  text.setLinkUrl(url);
}

// Only editors running the bound script can use this document's chat.
function docChat(message) {
  var lock=LockService.getDocumentLock();
  lock.waitLock(10000);
  try {
    var props=PropertiesService.getDocumentProperties(), user=PropertiesService.getUserProperties();
    var id=user.getProperty('pf_chat_uid');
    if(!id){ id=Utilities.getUuid(); user.setProperty('pf_chat_uid', id); }
    var items=JSON.parse(props.getProperty('pf_chat_v2')||'[]');
    if(message){
      var text=String(message.text||'').trim();
      if(!text || text.length>1000) throw Error(local_('Use 1–1000 characters.', '消息长度应为 1–1000 字。'));
      var name=String(message.name||'').trim().slice(0,40)||'Debater';
      setMyName(name);
      items.push({uid:id,n:name,t:text});
      while(Utilities.newBlob(JSON.stringify(items)).getBytes().length>8500) items.shift();
      props.setProperty('pf_chat_v2',JSON.stringify(items));
    }
    return {items:items,uid:id,name:getMyName(),language:getSettings().language};
  } finally { lock.releaseLock(); }
}
