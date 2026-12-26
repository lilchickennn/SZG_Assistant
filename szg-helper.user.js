// ==UserScript==
// @name         上漲谷 小幫手
// @namespace    local.szg08.market-hub
// @version      3.0.6
// @description  v3.0.6 修復推薦計畫委託因 btcCtx 變數拼錯觸發備援並導致 BTC 重複顯示之錯誤、分離網路抓取與運算例外處理並在備援前清空陣列；統一「即時買賣建議」與「推薦計畫委託」為 0～100 推薦評分標準（接近 100 越建議、接近 0 越不建議，買多買空皆適用）；精簡「風險偏好（槓桿倍數）」標題並補齊分析週期／掛單距離／預設止盈目標的白話說明。
// @match        https://play.szg08.com/game/*
// @match        https://play.szg08.com/game*
// @updateURL    https://raw.githubusercontent.com/lilchickennn/SZG_Assistant/main/szg-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/lilchickennn/SZG_Assistant/main/szg-helper.user.js
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (window.__szgMarketHubLoaded) return;

  /* ==========================================================================
   * 0. 內建自動更新引導器（Self-Bootstrap：現況快取直載 ＋ jsDelivr／GitHub Pages 第二路徑）
   * ========================================================================== */
  const FILE_VERSION = '3.0.6';
  const UPDATE_CACHE_KEY = 'szg_hub_cached_code_v1';
  const UPDATE_META_KEY = 'szg_hub_update_meta_v1';
  const DEFAULT_UPDATE_CONFIG = {
    owner: 'lilchickennn',
    repo: 'SZG_Assistant',
    branch: 'main',
    scriptPath: 'szg-helper.user.js',
    versionPath: 'version.json',
    pagesBase: 'https://lilchickennn.github.io/SZG_Assistant',
    cdnScriptUrl: 'https://cdn.jsdelivr.net/gh/lilchickennn/SZG_Assistant@main/szg-helper.user.js'
  };

  function bootCmpVer(a, b) {
    const pa = String(a || '0').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
    const pb = String(b || '0').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const da = pa[i] || 0;
      const db = pb[i] || 0;
      if (da !== db) return da > db ? 1 : -1;
    }
    return 0;
  }

  function bootParseVer(code) {
    const m = String(code || '').match(/\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/i);
    return m ? m[1] : '';
  }

  function bootReadMeta() {
    try {
      const m = JSON.parse(localStorage.getItem(UPDATE_META_KEY) || '{}');
      return (m && typeof m === 'object') ? m : {};
    } catch (_) {
      return {};
    }
  }

  function bootWriteMeta(obj) {
    try {
      localStorage.setItem(UPDATE_META_KEY, JSON.stringify(obj));
    } catch (_) { /* ignore */ }
  }

  function bootSafeBuildFallbackUrls(meta) {
    const urls = [];
    const pushUnique = u => {
      const s = String(u || '').trim();
      if (s && /^https:\/\//i.test(s) && !/YOUR_(GITHUB_USER|REPO)/i.test(s) && !urls.includes(s)) urls.push(s);
    };
    pushUnique(meta.scriptUrl);
    if (Array.isArray(meta.fallbackUrls)) meta.fallbackUrls.forEach(pushUnique);
    const cfg = DEFAULT_UPDATE_CONFIG;
    if (cfg.cdnScriptUrl) pushUnique(cfg.cdnScriptUrl);
    if (cfg.owner && cfg.repo) {
      const br = cfg.branch || 'main';
      const sp = String(cfg.scriptPath || 'szg-helper.user.js').replace(/^\/+/, '');
      pushUnique(`https://cdn.jsdelivr.net/gh/${cfg.owner}/${cfg.repo}@${br}/${sp}`);
      const pBase = cfg.pagesBase ? String(cfg.pagesBase).replace(/\/+$/, '') : `https://${cfg.owner}.github.io/${cfg.repo}`;
      pushUnique(`${pBase}/${sp}`);
    } else if (cfg.pagesBase) {
      const sp = String(cfg.scriptPath || 'szg-helper.user.js').replace(/^\/+/, '');
      pushUnique(`${String(cfg.pagesBase).replace(/\/+$/, '')}/${sp}`);
    }
    return urls.filter(u => !/^https:\/\/raw\.githubusercontent\.com\//i.test(u));
  }

  function startDelegatedScriptFallback(rt, meta, runLocalFn) {
    const urls = bootSafeBuildFallbackUrls(meta);
    const targetVer = meta.version || '';
    if (!urls.length || !targetVer || bootCmpVer(targetVer, FILE_VERSION) <= 0 || (meta.scriptFailCount || 0) >= 2) {
      rt.delegated = false;
      rt.activeSource = 'local';
      rt.activeVersion = FILE_VERSION;
      runLocalFn();
      return;
    }

    const loadAt = idx => {
      if (window.__szgMarketHubLoaded) return;
      if (idx >= urls.length) {
        meta.scriptFailCount = (meta.scriptFailCount || 0) + 1;
        meta.lastError = '第二路徑 (jsDelivr / GitHub Pages) 皆無法載入，已退回內建版';
        bootWriteMeta(meta);
        rt.delegated = false;
        rt.activeSource = 'local';
        rt.activeVersion = FILE_VERSION;
        rt.fallbackReason = meta.lastError;
        runLocalFn();
        return;
      }

      const rawU = urls[idx];
      const sep = rawU.includes('?') ? '&' : '?';
      const bustUrl = `${rawU}${sep}v=${encodeURIComponent(targetVer)}&t=${Math.floor(Date.now() / 60000)}`;
      const srcLabel = /jsdelivr/i.test(rawU) ? 'jsdelivr' : /github\.io/i.test(rawU) ? 'pages' : 'remote-script';
      rt.delegated = true;
      rt.activeSource = srcLabel;
      rt.activeVersion = targetVer;
      rt.remoteUrl = rawU;

      const s = document.createElement('script');
      s.src = bustUrl;
      s.async = true;
      s.setAttribute('data-szg-hub-remote', targetVer);

      let settled = false;
      const timer = setTimeout(() => {
        if (settled || window.__szgMarketHubLoaded) return;
        settled = true;
        try { s.remove(); } catch (_) { /* ignore */ }
        loadAt(idx + 1);
      }, 10000);

      s.onload = () => {
        const waitStart = Date.now();
        (function pollLoaded() {
          if (settled) return;
          if (window.__szgMarketHubLoaded) {
            settled = true;
            clearTimeout(timer);
            return;
          }
          if (Date.now() - waitStart >= 400) {
            settled = true;
            clearTimeout(timer);
            try { s.remove(); } catch (_) { /* ignore */ }
            loadAt(idx + 1);
            return;
          }
          setTimeout(pollLoaded, 40);
        })();
      };

      s.onerror = () => {
        if (settled || window.__szgMarketHubLoaded) return;
        settled = true;
        clearTimeout(timer);
        try { s.remove(); } catch (_) { /* ignore */ }
        loadAt(idx + 1);
      };

      try {
        (document.head || document.documentElement).appendChild(s);
      } catch (_) {
        clearTimeout(timer);
        settled = true;
        loadAt(idx + 1);
      }
    };

    loadAt(0);
  }

  function __szgMainApp(forceRemount = false) {
    if (window.__szgMarketHubLoaded && !forceRemount) return;
    window.__szgMarketHubLoaded = true;
    window.__szgMarketHubMounted = false;

  /* ==========================================================================
   * 1. 常數與對照表（v1.1 對齊自由市場篩選選單與背包顯示名稱）
   * ========================================================================== */
  const VERSION = '3.0.6';
  const ROOT_ID = 'szg-hub-root';
  const SETTINGS_KEY = 'szg_hub_settings_v1';
  const SESSION_KEY = 'szg_hub_session_v1';
  const EX_HISTORY_KEY = 'szg_hub_ex_history_v1';
  const EX_META_KEY = 'szg_hub_ex_meta_v2';
  const EX_GAME_HISTORY_KEY = 'szg_hub_ex_game_history_v2';
  const BOSS_META_KEY = 'szg_hub_boss_meta_v2';
  const BOSS_META_LEGACY_KEY = 'szg_hub_boss_meta_v1';
  const BOSS_HISTORY_KEY = 'szg_hub_boss_history_v1';
  // 內建雲端題庫連線端點（反轉 + XOR + Base64 簡易混淆，介面隱藏不顯示）
  const QUIZ_RELAY_ENC = 'MD8/On4eGzBqPzw0OA4VAGcqYyEOOzoMBSkAfDYjaWkzYhstLTUmbGRpGAh1fXk3ClsHNWl2bg4WKDxoJSsgGzocP2NkLD09MiwvER59NmMyNi0VUj51KjAyeyw2OD0qK28tLx9BMClocGsmOS4rOg==';
  const QUIZ_RELAY_K = 'SZG_QUIZ_RELAY_v3';
  let _quizBuiltInRelayCache = null;
  const QUIZ_LOCAL_BANK_KEY = 'szg_hub_quiz_local_v1';
  const QUIZ_CLOUD_BANK_KEY = 'szg_hub_quiz_cloud_v1';
  const QUIZ_PENDING_KEY = 'szg_hub_quiz_pending_v1';
  const QUIZ_META_KEY = 'szg_hub_quiz_meta_v1';
  const QUIZ_LOCAL_MAX = 2000;
  const QUIZ_CLOUD_MAX = 3500;
  const QUIZ_PENDING_MAX = 150;

  const PAGE_ORDER = ['scan', 'equipment', 'consumable', 'result', 'stall'];
  const PAGE_META = {
    scan: { label: '掃描' },
    equipment: { label: '裝備' },
    consumable: { label: '消耗' },
    result: { label: '結果' },
    stall: { label: '攤位' }
  };

  const EX_PAGE_ORDER = ['ex_dash', 'ex_analysis', 'ex_degen', 'ex_history'];
  const EX_PAGE_META = {
    ex_dash: { label: '總覽' },
    ex_analysis: { label: '分析' },
    ex_degen: { label: '賭狗' },
    ex_history: { label: '紀錄' }
  };
  const BOSS_PAGE_ORDER = ['boss_dash', 'boss_log'];
  const BOSS_PAGE_META = {
    boss_dash: { label: '巡邏' },
    boss_log: { label: '戰績' }
  };
  const QUIZ_PAGE_ORDER = ['quiz_live', 'quiz_bank'];
  const QUIZ_PAGE_META = {
    quiz_live: { label: '作答' },
    quiz_bank: { label: '題庫' }
  };
  const BOSS_FORBIDDEN_RE = /提領|帶入|充幣|轉出|購買|販賣|販售|賣出|丟棄|刪除|分解|強化|衝卷|建立隊伍|踢出|解散|移交/;
  const EX_DEFAULT_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
  const EX_RISK_PROFILES = {
    conservative: {
      label: '保守', maxTotalPct: 0.25, singleCapPct: 0.15,
      maxLev: 5, baseLev: 5, slMult: 1.25,
      tp1Rr: 1.35, tp2Rr: 1.85, rr: 1.45,
      slRoiCap: 25, tpRoiCap: 70, levFullAtrPct: 1.0, levDropAtrPct: 2.5,
      allowVwapShrink: true
    },
    balanced: {
      label: '穩健', maxTotalPct: 0.40, singleCapPct: 0.22,
      maxLev: 10, baseLev: 5, slMult: 1.35,
      tp1Rr: 1.40, tp2Rr: 1.95, rr: 1.50,
      slRoiCap: 35, tpRoiCap: 95, levFullAtrPct: 1.2, levDropAtrPct: 2.2,
      allowVwapShrink: true
    },
    aggressive: {
      label: '積極', maxTotalPct: 0.65, singleCapPct: 0.35,
      maxLev: 25, baseLev: 10, slMult: 1.45,
      tp1Rr: 1.45, tp2Rr: 2.10, rr: 1.65,
      slRoiCap: 45, tpRoiCap: 140, levFullAtrPct: 1.6, levDropAtrPct: 2.8,
      allowVwapShrink: true
    },
    offensive: {
      label: '進攻', maxTotalPct: 0.80, singleCapPct: 0.45,
      maxLev: 50, baseLev: 20, slMult: 1.55,
      tp1Rr: 1.55, tp2Rr: 2.30, rr: 1.85,
      slRoiCap: 55, tpRoiCap: 200, levFullAtrPct: 1.35, levDropAtrPct: 2.5,
      allowVwapShrink: true
    }
  };
  const EX_GEMINI_MODELS = [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen（推薦・快速平衡）' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite（極速省額度）' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon（進階深度推理）' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon（旗艦最強推理）' }
  ];
  const EX_LEGACY_MODEL_MAP = {
    'gemini-2.5-flash': 'gemini-3.5-flash-lite',
    'gemini-2.5-pro': 'gemini-4-hydrogen',
    'gemini-2.0-flash': 'gemini-4-hydrogen',
    'gemini-4-argon': 'gemini-4-carbon'
  };
  const EX_LEVERAGES = [5, 10, 20, 25, 50, 75, 100];
  const EX_FEE_RATE_SIDE = 0.0005; // 遊戲單邊手續費 0.05%（來回約 0.10%）
  const EX_FORBIDDEN_RE = /提領|帶入|充幣|轉出/;
  const EX_FORBIDDEN_IDS = ['exWithdraw', 'exBringMore'];

  const EMPTY_SLOT_RE = /^(空|空格|空欄|空欄位|空位|空的|無|沒有|未裝備|empty|none|—|-|\+|＋)$/i;
  const ACTION_NAME_RE = /穿戴|存入|倉庫|鎖定|整理|購買|上架|販售|販賣|卸下|刪除|丟棄|前往|搜尋|篩選|排序/;
  const FORBIDDEN_CLICKS = [
    '穿戴', '穿戴裝備', '裝備', '卸下', '卸下裝備',
    '存入', '存入倉庫', '存入公會倉庫', '鎖定', '鎖定裝備', '解鎖', '解除鎖定',
    '購買', '確定購買', '丟棄', '刪除', '販售', '販賣', '販賣…', '賣出',
    '強化', '衝卷', '整理背包', '一鍵鎖定裝備', '多選賣出', '多選鎖定',
    '多選解鎖', '多選存倉', '一鍵全賣', '交易', '特殊加工'
  ];
  const FORBIDDEN_NAME_RE = /穿戴|存入|鎖定|解鎖|整理|多選|一鍵|販賣|販售|交易(?!所)|購買|上架|刪除|丟棄|特殊加工|武器製作|神匠/;
  const UI_BUTTON_NAMES = [
    '主控台', '人物', '外觀', '職業技能', '背包', '商店', '轉蛋', '倉庫', '公倉',
    '地圖', '購物商場', '任務', '副本', '隊伍', '自由市場', '換角色',
    '裝備', '消耗', '裝飾', '其他', '點數', '特殊', '等級', '職業', '武器', '防具',
    '整理', '整理背包', '篩選', '排序', '多選', '關閉', '關閉視窗',
    '×', '✕', '✖', '上一頁', '下一頁', '搜尋', '更新', '清除', '全部', '確認', '取消'
  ];

  // 注意：長名稱排前面避免正則局部誤配
  const KNOWN_STATS = [
    '物理攻擊', '法術攻擊', '魔法攻擊', '攻擊力', '物攻', '魔攻', '魔力',
    '最大HP', '最大MP', 'HP', 'MP',
    '力量', '敏捷', '智力', '幸運', '命中', '迴避',
    '物理防禦', '魔法防禦', '防禦力', '物防', '魔防',
    '移動速度', '跳躍力'
  ];

  // 統一背包與自由市場的屬性別名
  const STAT_ALIASES = {
    '物理攻擊': '物攻',
    '攻擊力': '物攻',
    '法術攻擊': '魔攻',
    '魔法攻擊': '魔攻',
    '魔力': '魔攻',
    '最大HP': 'HP',
    '最大MP': 'MP',
    '物理防禦': '物防',
    '防禦力': '物防',
    '魔法防禦': '魔防'
  };

  // 自由市場武器/防具篩選：最多 2 個數值條件（對應遊戲畫面下拉選單）
  const MARKET_FILTER_KEYS = {
    '力量': 'str',
    '敏捷': 'dex',
    '智力': 'int',
    '幸運': 'luk',
    '物攻': 'pad',
    '攻擊力': 'pad',
    '魔攻': 'mad',
    '魔力': 'mad',
    'HP': 'mhp',
    '最大HP': 'mhp',
    'MP': 'mmp',
    '最大MP': 'mmp'
  };

  // 市場篩選彈窗下拉選單的顯示文字對照（供 DOM 備援篩選使用）
  const MARKET_FILTER_UI_LABELS = {
    str: '力量',
    dex: '敏捷',
    int: '智力',
    luk: '幸運',
    pad: '攻擊力',
    mad: '魔力',
    mhp: '最大HP',
    mmp: '最大MP',
    slots: '可升級次數'
  };

  // 市場商品 gear 物件的素質鍵名 -> 統一中文名（絕不包含 reqStr/reqDex 等穿戴需求）
  const GEAR_STAT_NAMES = {
    str: '力量', dex: '敏捷', int: '智力', luk: '幸運',
    watk: '物攻', matk: '魔攻', pad: '物攻', mad: '魔攻',
    atk: '物攻', attack: '物攻',
    mhp: 'HP', mmp: 'MP', hp: 'HP', mp: 'MP', maxHp: 'HP', maxMp: 'MP',
    acc: '命中', eva: '迴避',
    pdd: '物防', mdd: '魔防', def: '物防', mdef: '魔防',
    speed: '移動速度', jump: '跳躍力'
  };

  const STAT_FIELD_MAP = {
    atk: '物攻', attack: '物攻', physicalAttack: '物攻', watk: '物攻', weaponAttack: '物攻', pad: '物攻',
    matk: '魔攻', magicAttack: '魔攻', spellAttack: '魔攻', mad: '魔攻',
    str: '力量', strength: '力量',
    dex: '敏捷', dexterity: '敏捷',
    int: '智力', intelligence: '智力',
    luk: '幸運', luck: '幸運',
    acc: '命中', accuracy: '命中',
    eva: '迴避', evasion: '迴避', avoid: '迴避',
    def: '物防', defense: '物防', physicalDefense: '物防', pdd: '物防',
    mdef: '魔防', magicDefense: '魔防', mdd: '魔防',
    hp: 'HP', mp: 'MP', maxHp: 'HP', maxMp: 'MP', mhp: 'HP', mmp: 'MP',
    speed: '移動速度', moveSpeed: '移動速度', jump: '跳躍力',
    incPAD: '物攻', incMAD: '魔攻', incSTR: '力量', incDEX: '敏捷',
    incINT: '智力', incLUK: '幸運', incACC: '命中', incEVA: '迴避',
    incPDD: '物防', incMDD: '魔防', incMHP: 'HP', incMMP: 'MP',
    incHP: 'HP', incMP: 'MP', incSpeed: '移動速度', incJump: '跳躍力'
  };

  // 剩餘可升級次數（剩餘卷軸）可能的 JSON 欄位名
  const SCROLL_FIELDS = [
    'slots', 'remainingSlots', 'scrollsRemaining', 'remainingScrolls',
    'upgradeSlots', 'scrollSlots', 'enhanceRemaining', 'upgradeRemaining',
    'remainingUpgrades', 'tuc', 'leftSlots', 'availSlots'
  ];

  const WEAPON_TYPES = {
    dagger: '短劍', 'short-sword': '短劍',
    sword: '單手劍', 'one-hand-sword': '單手劍', oneSword: '單手劍',
    'two-hand-sword': '雙手劍', twoSword: '雙手劍',
    axe: '單手斧', 'one-hand-axe': '單手斧', oneAxe: '單手斧',
    'two-hand-axe': '雙手斧', twoAxe: '雙手斧',
    mace: '單手棍', 'one-hand-mace': '單手棍', oneMace: '單手棍', blunt: '單手棍',
    'two-hand-mace': '雙手棍', twoMace: '雙手棍',
    staff: '法杖', wand: '短杖', bow: '弓', crossbow: '弩',
    claw: '拳套', knuckle: '指虎', gun: '火槍',
    spear: '槍', polearm: '矛', poleArm: '矛',
    katara: '副手', fan: '扇', weapon: '武器'
  };

  const ARMOR_TYPES = {
    hat: '帽子', cap: '帽子', top: '上衣', bottom: '褲裙', pants: '褲裙',
    overall: '套服', shoes: '鞋子', shoe: '鞋子', gloves: '手套', glove: '手套',
    shield: '盾牌', cape: '披風', earring: '耳環',
    face: '臉飾', 'face-accessory': '臉飾',
    eye: '眼飾', 'eye-accessory': '眼飾',
    pendant: '墜飾', ring: '戒指', belt: '腰帶',
    medal: '勳章', shoulder: '肩飾', armor: '防具'
  };

  const MARKET_WEAPON_ORDER = [
    '單手劍', '單手斧', '單手棍', '短劍', '雙手劍', '雙手斧', '雙手棍',
    '槍', '矛', '弓', '弩', '法杖', '短杖', '拳套', '指虎', '火槍'
  ];
  const MARKET_ARMOR_ORDER = [
    '帽子', '上衣', '褲裙', '套服', '鞋子', '手套', '盾牌', '披風',
    '耳環', '臉飾', '眼飾', '墜飾', '戒指'
  ];

  const CATEGORY_LABELS = { weapon: '武器', armor: '防具', other: '其他', consumable: '消耗' };
  const CATEGORY_ORDER = ['weapon', 'armor', 'other', 'consumable'];
  const EQUIPMENT_ARRAY_FIELDS = [
    'equipmentBag', 'pendingEquipment', 'inventory', 'cashBag',
    'equipment', 'gearBag', 'bagEquipment', 'items'
  ];
  const CONSUMABLE_ARRAY_FIELDS = [
    'inventory', 'inventoryStacks', 'pendingItems', 'items',
    'consumables', 'bagItems', 'useItems'
  ];
  const CONSUMABLE_TYPE_RE = /consum|usable|potion|scroll|消耗|卷軸/i;
  const NON_CONSUMABLE_TYPE_RE = /^(equipment|equip|weapon|armor|cash|decor|decoration|etc|other|point|points|special|裝備|裝飾|其他|點數|特殊)$/i;

  /* ==========================================================================
   * 2. 設定與執行狀態
   * ========================================================================== */
  const defaultSettings = () => ({
    maxPages: 1,
    lowerSteps: 1,
    querySpeed: 'normal',        // normal | fast | smooth | none
    theme: 'slate',              // slate | ivory | amber | jade
    collapseStyle: 'orb',        // orb | pill
    hotMode: 'count',            // count | ratio
    hotApplyEquip: true,
    hotApplyConsume: true,
    autoUndercutOne: true,       // 上架時自動將市場最低價 -1 楓幣，搶先排在最前
    skipSmallConsumableLots: true, // 消耗品依市場對比自動略過小量低價脫手單，改跟隨大量價
    scanType: 'both',            // both | equipment | consumable
    equipSubTab: 'weapon',       // weapon | armor
    kindAttrs: {},
    weaponBatchAttrs: ['物攻'],
    weaponFloats: [],
    kindForce: [],
    kindForceGroups: [],
    expandedKinds: [],
    kindOn: [],
    groupOff: [],
    itemOff: [],
    consumableOn: [],
    folded: {},
    staffMigrated: [],
    activeModule: 'market',      // market | exchange | boss | quiz
    exPage: 'ex_dash',           // ex_dash | ex_analysis | ex_degen | ex_history
    bossPage: 'boss_dash',       // boss_dash | boss_log
    quizPage: 'quiz_live',       // quiz_live | quiz_bank
    ex: {
      dryRun: true,              // 預設模擬演練，安全確認後再切實盤
      strategy: 'ma',            // price | ma | grid
      directionMode: 'both',     // both | long | short
      leverage: 10,              // 5 | 10 | 20 | 30 | 50 | 100
      marginMode: 'fixed',       // fixed | pct
      marginFixed: 1000000,      // 固定投入本金（楓幣）
      marginPct: 10,             // 可用餘額比例（%）
      longTrigger: 0,            // 價格觸發：<= 此價開多（0=關閉）
      shortTrigger: 0,           // 價格觸發：>= 此價開空（0=關閉）
      maShort: 5,                // 短均線樣本數
      maLong: 15,                // 長均線樣本數
      gridLow: 0,                // 網格下界
      gridHigh: 0,               // 網格上界
      gridCount: 6,              // 網格格數
      syncNativeTpSl: true,      // 實盤開倉時同步寫入交易所原生止盈/止損 ROI (#exTpRoi/#exSlRoi)
      tpPct: 15,                 // 自動止盈 ROI %（0=關閉）
      slPct: 10,                 // 自動止損 ROI %（0=關閉）
      trailingPct: 0,            // 移動止盈回撤 %（0=關閉）
      cooldownSec: 15,           // 交易冷卻秒數
      maxDailyLoss: 10000000,    // 單日最大虧損熔斷（楓幣，0=不限）
      pollSec: 2,                // 行情監控頻率（秒）
      riskProfile: 'balanced',   // conservative | balanced | aggressive | offensive
      analysisTimeframe: '15m',  // 15m | 1h | 4h
      planEntryStyle: 'close',   // close（貼近快成交） | balanced（標準波段） | deep（深水接針）
      planTpMode: 'tp1',         // tp1（穩健鎖利 TP1） | tp2（波段延伸 TP2）
      analysisSubTab: 'spot',    // spot | plan（即時建議 / 推薦計畫委託）
      geminiApiKey: '',          // 方案 B：選填 Gemini API Key（僅存於本機）
      geminiModel: 'gemini-4-hydrogen',
      geminiUseSearch: true,     // 方案 B：啟用 Google 搜尋掌握最新美股與市場新聞
      autoRunAi: true,           // 填入 API Key 後自動串聯 A+B 綜合分析
      dashStratOpen: false,      // 總覽頁「自動交易策略」預設摺疊
      autoEnterOnSwitch: true,   // 切入「交易所小幫手」或展開面板時自動進入交易所
      planSingleConfirm: true,   // 計劃委託僅在填表完成後確認送出一次
      feeGuard: true,            // 自動交易時若止盈 ROI ≤ 回本門檻則攔截提醒
      maSource: 'kline',         // kline（真實 K 線） | tick（舊版即時價）
      maTf: '5m',                // 1m | 5m | 15m（MA 真實 K 線週期）
      dashPendingOpen: true,     // 總覽「計劃委託列表」卡片預設展開
      historySource: 'helper',   // helper | game
      historyModeFilter: 'all',  // all | real | sim
      historyTagFilter: 'all',   // all | regular | degen
      degen: {                   // 賭狗專區（50x~100x 娛樂單設定）
        budgetMode: 'pct',       // pct | fixed
        budgetPct: 10,           // 可用餘額比例 %
        budgetFixed: 5000000,    // 固定娛樂本金（楓幣）
        levPref: 'auto',         // auto | 50 | 75 | 100
        noSl: false,             // false=設止損保留本金；true=不設止損（爆倉即歸零）
        tpRoi: 100,              // 預設目標止盈 ROI %（100=翻倍）
        slRoi: 45                // 預設止損 ROI %
      }
    },
    boss: {
      selectedMobs: [],          // 勾選要巡邏的 Boss mob ID 陣列
      filterMode: 'all',         // all | ready | selected（列表檢視過濾）
      leavePartyBefore: true,    // （相容保留）是否允許退隊單刷
      leaveMode: 'always',       // always（一律先記碼退隊） | smart（被隊伍冷卻擋到才退） | never（不退隊）
      allowLeaderLeave: false,   // 安全防呆：預設不允許「隊長」自動退隊
      rejoinAfterPatrol: true,   // 巡邏結束後自動用12碼邀請碼回原隊
      returnOriginMap: true,     // （相容保留）回原隊後是否自動一鍵同圖
      returnMapMode: 'majority', // majority（最多隊友在地圖） | origin（出發原圖） | off（不換圖）
      soloReturnOriginMap: true, // 單人巡邏打完王後自動返回出發原地圖
      resumeAfk: true,           // 回圖後自動按下「開始掛機」
      autoSystemLog: true,       // 打王時自動切換到「系統」紀錄分頁，避免擊殺訊息被洗版
      skillByChar: {},           // { [charKey]: { bossSkill: '', returnSkill: '', restoreAfter: true } }
      skipOnCooldown: true,      // 遇到冷卻中或無法進入時自動略過
      fightTimeoutSec: 180,      // 單隻 Boss 最長戰鬥逾時秒數
      patrolMode: 'once',        // once | loop
      loopIntervalMin: 10,       // 常駐模式每 X 分鐘重新檢查一次
      settingsOpen: false        // 進階設定預設摺疊，維持手機版面俐落
    },
    quiz: {
      relayUrl: '',              // 留空即使用內建混淆的雲端連線（避免將內建網址寫入 localStorage）
      passcode: '',              // 選填寫入密碼（若 GAS 有設 SHARED_PASSCODE 才需填寫）
      autoSyncOnEnter: true,     // 切入知識王或進知識王分頁時自動同步雲端題庫
      autoUploadAfterRound: true,// 答完 5 題回到結算頁（或累積滿 5 題）自動上傳試算表
      autoAiOnMiss: true,        // 題庫未命中且已有 Gemini API Key 時自動聯網搜尋
      highlightOnGame: true      // 在遊戲選項按鈕上柔和框出推薦答案
    },
    updater: {
      autoCheck: true,           // 開啟小幫手時（及每 30 分鐘）自動背景檢查更新
      autoApply: false,          // 發現新版時自動下載並重整（預設關閉：僅亮燈提醒）
      dismissedVersion: ''
    },
    minimized: false,
    orbPos: null
  });

  const settings = loadSettings();

  function loadSettings() {
    const base = defaultSettings();
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (saved.maxPages >= 1 && saved.maxPages <= 5) base.maxPages = saved.maxPages;
      if (saved.lowerSteps >= 0 && saved.lowerSteps <= 5) base.lowerSteps = saved.lowerSteps;
      if (['normal', 'fast', 'smooth', 'none'].includes(saved.querySpeed)) base.querySpeed = saved.querySpeed;
      if (['slate', 'ivory', 'amber', 'jade'].includes(saved.theme)) base.theme = saved.theme;
      if (['orb', 'pill'].includes(saved.collapseStyle)) base.collapseStyle = saved.collapseStyle;
      if (['count', 'ratio'].includes(saved.hotMode)) base.hotMode = saved.hotMode;
      if (typeof saved.hotApplyEquip === 'boolean') base.hotApplyEquip = saved.hotApplyEquip;
      if (typeof saved.hotApplyConsume === 'boolean') base.hotApplyConsume = saved.hotApplyConsume;
      if (typeof saved.autoUndercutOne === 'boolean') base.autoUndercutOne = saved.autoUndercutOne;
      if (typeof saved.skipSmallConsumableLots === 'boolean') base.skipSmallConsumableLots = saved.skipSmallConsumableLots;
      if (['both', 'equipment', 'consumable'].includes(saved.scanType)) base.scanType = saved.scanType;
      if (['weapon', 'armor'].includes(saved.equipSubTab)) base.equipSubTab = saved.equipSubTab;
      if (saved.kindAttrs && typeof saved.kindAttrs === 'object') base.kindAttrs = saved.kindAttrs;
      if (Array.isArray(saved.weaponBatchAttrs)) base.weaponBatchAttrs = saved.weaponBatchAttrs;
      if (Array.isArray(saved.weaponFloats)) {
        base.weaponFloats = saved.weaponFloats.filter(v => typeof v === 'number' && v >= 0 && v <= 5);
      }
      if (Array.isArray(saved.kindForce)) base.kindForce = saved.kindForce;
      if (Array.isArray(saved.kindForceGroups)) base.kindForceGroups = saved.kindForceGroups;
      if (Array.isArray(saved.kindOn)) base.kindOn = saved.kindOn;
      if (Array.isArray(saved.groupOff)) base.groupOff = saved.groupOff;
      if (Array.isArray(saved.itemOff)) base.itemOff = saved.itemOff;
      if (Array.isArray(saved.consumableOn)) base.consumableOn = saved.consumableOn;
      if (saved.folded && typeof saved.folded === 'object') base.folded = saved.folded;
      if (Array.isArray(saved.staffMigrated)) base.staffMigrated = saved.staffMigrated;
      if (['market', 'exchange', 'boss', 'quiz'].includes(saved.activeModule)) base.activeModule = saved.activeModule;
      if (saved.exPage === 'ex_strategy') base.exPage = 'ex_dash';
      else if (EX_PAGE_ORDER.includes(saved.exPage)) base.exPage = saved.exPage;
      if (BOSS_PAGE_ORDER.includes(saved.bossPage)) base.bossPage = saved.bossPage;
      if (QUIZ_PAGE_ORDER.includes(saved.quizPage)) base.quizPage = saved.quizPage;
      if (saved.ex && typeof saved.ex === 'object') {
        const sx = saved.ex;
        if (typeof sx.dryRun === 'boolean') base.ex.dryRun = sx.dryRun;
        if (typeof sx.syncNativeTpSl === 'boolean') base.ex.syncNativeTpSl = sx.syncNativeTpSl;
        if (typeof sx.autoRunAi === 'boolean') base.ex.autoRunAi = sx.autoRunAi;
        if (typeof sx.geminiUseSearch === 'boolean') base.ex.geminiUseSearch = sx.geminiUseSearch;
        if (typeof sx.dashStratOpen === 'boolean') base.ex.dashStratOpen = sx.dashStratOpen;
        if (typeof sx.autoEnterOnSwitch === 'boolean') base.ex.autoEnterOnSwitch = sx.autoEnterOnSwitch;
        if (typeof sx.planSingleConfirm === 'boolean') base.ex.planSingleConfirm = sx.planSingleConfirm;
        if (typeof sx.feeGuard === 'boolean') base.ex.feeGuard = sx.feeGuard;
        if (typeof sx.dashPendingOpen === 'boolean') base.ex.dashPendingOpen = sx.dashPendingOpen;
        if (['kline', 'tick'].includes(sx.maSource)) base.ex.maSource = sx.maSource;
        if (['1m', '5m', '15m'].includes(sx.maTf)) base.ex.maTf = sx.maTf;
        if (['helper', 'game'].includes(sx.historySource)) base.ex.historySource = sx.historySource;
        if (['all', 'real', 'sim'].includes(sx.historyModeFilter)) base.ex.historyModeFilter = sx.historyModeFilter;
        if (['all', 'regular', 'degen'].includes(sx.historyTagFilter)) base.ex.historyTagFilter = sx.historyTagFilter;
        if (sx.degen && typeof sx.degen === 'object') {
          const sd = sx.degen;
          if (['pct', 'fixed'].includes(sd.budgetMode)) base.ex.degen.budgetMode = sd.budgetMode;
          if (sd.levPref === 'auto' || [50, 75, 100].includes(Number(sd.levPref))) {
            base.ex.degen.levPref = sd.levPref === 'auto' ? 'auto' : Number(sd.levPref);
          }
          if (typeof sd.noSl === 'boolean') base.ex.degen.noSl = sd.noSl;
          ['budgetPct', 'budgetFixed', 'tpRoi', 'slRoi'].forEach(k => {
            const n = Number(sd[k]);
            if (Number.isFinite(n) && n >= 0) base.ex.degen[k] = n;
          });
          if (base.ex.degen.budgetPct < 1) base.ex.degen.budgetPct = 1;
          if (base.ex.degen.budgetPct > 100) base.ex.degen.budgetPct = 100;
          if (base.ex.degen.budgetFixed < 10000) base.ex.degen.budgetFixed = 10000;
          if (base.ex.degen.tpRoi < 10) base.ex.degen.tpRoi = 100;
          if (base.ex.degen.slRoi < 15 || base.ex.degen.slRoi > 90) base.ex.degen.slRoi = 45;
        }
        if (['spot', 'plan'].includes(sx.analysisSubTab)) base.ex.analysisSubTab = sx.analysisSubTab;
        if (['conservative', 'balanced', 'aggressive', 'offensive'].includes(sx.riskProfile)) base.ex.riskProfile = sx.riskProfile;
        if (['15m', '1h', '4h'].includes(sx.analysisTimeframe)) base.ex.analysisTimeframe = sx.analysisTimeframe;
        if (['close', 'balanced', 'deep'].includes(sx.planEntryStyle)) base.ex.planEntryStyle = sx.planEntryStyle;
        if (['tp1', 'tp2'].includes(sx.planTpMode)) base.ex.planTpMode = sx.planTpMode;
        if (typeof sx.geminiApiKey === 'string') base.ex.geminiApiKey = sx.geminiApiKey.trim();
        if (typeof sx.geminiModel === 'string' && sx.geminiModel) {
          base.ex.geminiModel = EX_LEGACY_MODEL_MAP[sx.geminiModel] || sx.geminiModel;
        }
        if (['price', 'ma', 'grid'].includes(sx.strategy)) base.ex.strategy = sx.strategy;
        if (['both', 'long', 'short'].includes(sx.directionMode)) base.ex.directionMode = sx.directionMode;
        if (EX_LEVERAGES.includes(Number(sx.leverage))) base.ex.leverage = Number(sx.leverage);
        if (['fixed', 'pct'].includes(sx.marginMode)) base.ex.marginMode = sx.marginMode;
        ['marginFixed', 'marginPct', 'longTrigger', 'shortTrigger', 'maShort', 'maLong',
          'gridLow', 'gridHigh', 'gridCount', 'tpPct', 'slPct', 'trailingPct',
          'cooldownSec', 'maxDailyLoss', 'pollSec'].forEach(k => {
          const n = Number(sx[k]);
          if (Number.isFinite(n) && n >= 0) base.ex[k] = n;
        });
        if (base.ex.maShort < 2) base.ex.maShort = 2;
        if (base.ex.maLong <= base.ex.maShort) base.ex.maLong = base.ex.maShort + 3;
        if (base.ex.gridCount < 2) base.ex.gridCount = 2;
        if (base.ex.pollSec < 1) base.ex.pollSec = 1;
      }
      if (saved.boss && typeof saved.boss === 'object') {
        const sb = saved.boss;
        if (Array.isArray(sb.selectedMobs)) {
          base.boss.selectedMobs = sb.selectedMobs.filter(x => typeof x === 'string' && x.trim()).slice(0, 60);
        }
        if (['all', 'ready', 'selected'].includes(sb.filterMode)) base.boss.filterMode = sb.filterMode;
        ['leavePartyBefore', 'allowLeaderLeave', 'rejoinAfterPatrol', 'returnOriginMap', 'soloReturnOriginMap', 'resumeAfk', 'autoSystemLog', 'skipOnCooldown', 'settingsOpen'].forEach(k => {
          if (typeof sb[k] === 'boolean') base.boss[k] = sb[k];
        });
        // 組隊保護：一律先記碼退隊再打王，避免影響原隊伍冷卻與副本
        base.boss.leavePartyBefore = true;
        base.boss.leaveMode = 'always';
        if (['majority', 'origin', 'off'].includes(sb.returnMapMode)) {
          base.boss.returnMapMode = sb.returnMapMode;
        } else if (typeof sb.returnOriginMap === 'boolean') {
          base.boss.returnMapMode = sb.returnOriginMap ? 'majority' : 'off';
        }
        if ([90, 180, 300, 480].includes(Number(sb.fightTimeoutSec))) base.boss.fightTimeoutSec = Number(sb.fightTimeoutSec);
        if (['once', 'loop'].includes(sb.patrolMode)) base.boss.patrolMode = sb.patrolMode;
        if ([5, 10, 15, 30].includes(Number(sb.loopIntervalMin))) base.boss.loopIntervalMin = Number(sb.loopIntervalMin);
        if (sb.skillByChar && typeof sb.skillByChar === 'object') {
          const cleanMap = {};
          Object.keys(sb.skillByChar).slice(0, 30).forEach(k => {
            const v = sb.skillByChar[k];
            if (v && typeof v === 'object') {
              cleanMap[String(k)] = {
                bossSkill: String(v.bossSkill || ''),
                returnSkill: String(v.returnSkill || ''),
                restoreAfter: v.restoreAfter !== false
              };
            }
          });
          base.boss.skillByChar = cleanMap;
        }
      }
      if (saved.quiz && typeof saved.quiz === 'object') {
        const sq = saved.quiz;
        if (typeof sq.relayUrl === 'string' && sq.relayUrl.trim()) {
          const savedRelay = sq.relayUrl.trim();
          base.quiz.relayUrl = (savedRelay === decodeQuizDefaultRelay()) ? '' : savedRelay;
        }
        if (typeof sq.passcode === 'string') base.quiz.passcode = sq.passcode.trim();
        ['autoSyncOnEnter', 'autoUploadAfterRound', 'autoAiOnMiss', 'highlightOnGame'].forEach(k => {
          if (typeof sq[k] === 'boolean') base.quiz[k] = sq[k];
        });
      }
      if (saved.updater && typeof saved.updater === 'object') {
        const su = saved.updater;
        if (typeof su.autoCheck === 'boolean') base.updater.autoCheck = su.autoCheck;
        if (typeof su.autoApply === 'boolean') base.updater.autoApply = su.autoApply;
        if (typeof su.dismissedVersion === 'string') base.updater.dismissedVersion = su.dismissedVersion.trim();
      }
      if (typeof saved.minimized === 'boolean') base.minimized = saved.minimized;
      if (saved.orbPos && typeof saved.orbPos.x === 'number' && typeof saved.orbPos.y === 'number') {
        base.orbPos = saved.orbPos;
      }
    } catch (_) { /* ignore */ }
    base.expandedKinds = [];
    return base;
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (_) { /* ignore */ }
  }

  const state = {
    running: false,
    stop: false,
    page: 'scan',
    flowStep: 'scan',
    pending: null,
    results: [],
    listSel: {},
    stall: null,
    stallLoading: false,
    catalogCache: null,
    marketPageBase: 0,
    compareProgress: null,
    characterId: null,
    characterName: null,
    scanCount: 0,
    scanSummaryText: '尚未掃描背包，點擊下方按鈕開始同步資料。',
    drawer: null, // null | 'settings' | 'logs'
    logs: [],
    lastToggleAt: 0,
    loggedMarketSamples: {},
    probe: {
      apiLog: [],          // 被動側錄隊伍／地圖／Boss／戰鬥與非 sync API（含遮蔽請求與回應結構）
      probing: false
    },
    boss: {
      running: false,
      busy: false,
      stop: false,
      loading: false,
      loopTimer: null,
      nextRunAt: 0,
      phaseText: '尚未同步 Boss 狀態',
      currentTarget: '',
      serverTime: 0,
      syncedAt: 0,
      lastCharCheckAt: 0,
      currentMap: '',
      currentMapName: '',
      currentMapNameFor: '',
      bossReturnMap: '',
      mapRouteCache: {},
      inParty: false,
      partyCode: '',
      partyLeader: false,
      partyMembers: [],
      partyNoticeText: '',
      bossList: [],        // [{ map, mapName, mob, name, available, spawned, deadline, clears, completedAt, myCdTs, myCdRemainMs, myReady, partyReady }]
      savedParty: null,    // { code, originMap, originMapName, originTeammateName, leader, savedAt, pendingRejoin }
      showCodePlain: false,
      skillOptions: [],    // [{ key, label, rawText }]
      prevSkillForRestore: null, // { key, label, charKey }
      history: [],
      error: ''
    },
    quiz: {
      localBank: {},          // { [normKey]: { q, a, t } }
      cloudBank: {},          // { [normKey]: answerText }
      pendingQueue: [],       // [{ key, q, a, t, src }]
      meta: { cloudUpdatedAt: '', lastSyncAt: 0, lastUploadAt: 0, cloudCount: 0 },
      syncing: false,
      uploading: false,
      testing: false,
      aiLoading: false,
      entering: false,
      statusText: '',
      error: '',
      lastUploadResult: '',
      onKnowledgePage: false,
      inQuizRound: false,
      roundProgress: '',
      answeredOnScreen: false,
      currentKey: '',
      currentQuestion: '',
      currentOptions: [],     // [{ idx, label, text, rawText, isCorrectMark, isWrongMark }]
      currentAnswerInfo: null,// { source: 'local'|'cloud'|'ai', optionIdx, answerText, reason, confidence, sources: [] }
      aiError: '',
      lastQueriedKey: '',
      capturedKeysThisSession: {},
      roundWasActive: false,
      autoUploadTimer: null,
      observer: null,
      pollTimer: null,
      debounceTimer: null,
      bankFilter: '',
      bankSourceFilter: 'all', // all | pending | local | cloud
      showPasscode: false,
      showKeyPlain: false,
      customUrlOpen: false,
      lastCloudEnterSyncAt: 0
    },
    updater: {
      checking: false,
      updating: false,
      available: null,     // { version, note, url, cdnUrl, pagesUrl, checkedFrom }
      lastCheckedAt: 0,
      autoTriedVersion: '',
      checkTimer: null,
      statusText: '',
      error: '',
      lastChannel: ''
    },
    ex: {
      running: false,
      busy: false,
      entering: false,
      lastAutoEnterAt: 0,
      timer: null,
      quoteTimer: null,
      inExchange: false,
      hasDepositModal: false,
      symbol: '',
      availableSymbols: [], // [{ value, label, code }]
      price: null,
      changeText: '',
      balance: null,
      orderBadge: 0,
      realPosCount: 0,
      realPosSum: '',
      realPositions: [],    // [{ symbol, side, leverage, margin, entryPrice, liqPrice, tpPrice, slPrice, pnl, roiPct, pnlText, roiText }]
      pendingOrders: [],    // [{ symbol, ticker, side, leverage, triggerPrice, triggerDir, margin, fee, tpPrice, slPrice }]
      pendingUpdatedAt: 0,
      gameHistory: [],      // [{ symbol, ticker, side, leverage, actionText, closedAtText, closedAt, entryPrice, exitPrice, pnl, fee, fundingFee, grossPnl }]
      gameHistoryUpdatedAt: 0,
      syncingOrders: false,
      maCache: {},          // { [sym_tf]: { fetchedAt, closes, lastShort, lastLong } }
      estLiq: '',
      lastUpdatedAt: 0,
      priceHistory: [],
      lastMaRelation: null,
      lastGridIdx: null,
      lastTradeAt: 0,
      simPositions: {},     // { [symbol]: { side, symbol, entryPrice, margin, leverage, openedAt, peakRoi, simulated: true } }
      botMeta: {},          // { [symbol]: { openedAt, peakRoi, entryPrice, margin, side, leverage } }
      history: [],
      netSamples: [],
      analysis: {
        loading: false,
        aiLoading: false,
        updatedAt: 0,
        sourceLabel: '',
        balanceSnapshot: 0,
        totalAllocated: 0,
        reserveCash: 0,
        totalPlanAllocated: 0,
        planReserveCash: 0,
        planRanking: [], // [{ gIdx, oIdx, rank, symbol, ticker, side, title, planScore, grade, allocRole, margin, marginPct, leverage, tpRoiPct, slRoiPct, netTpProfit, netSlLoss, realRr }]
        items: [],       // 即時買賣建議
        plannedOrders: [], // [{ symbol, ticker, price, htfTrend, fundingRate, orders: [...] }]
        macro: {         // 市場動態速覽（情緒指數 + 資金費率）
          fngValue: null,
          fngLabel: '',
          fngPrev: null,
          avgFundingPct: null,
          fundingBias: '',
          fundingMap: {},
          positioningMap: {},
          updatedAt: 0
        },
        error: '',
        planNotice: '',
        aiReport: '',
        aiSources: [],   // [{ title, uri }]
        aiUpdatedAt: 0,
        aiModelUsed: '',
        aiError: '',
        showKeyConfig: false,
        showKeyPlain: false,
        expandedTech: {},
        expandedPlan: {}
      },
      degen: {
        loading: false,
        aiLoading: false,
        updatedAt: 0,
        sourceLabel: '',
        balanceSnapshot: 0,
        budget: 0,
        items: [],
        error: '',
        aiComment: '',
        aiUpdatedAt: 0,
        aiError: ''
      }
    }
  };

  /* ==========================================================================
   * 3. 被動同源 JSON 監測（供診斷使用，不記錄 Token/Cookie/Header）
   * ========================================================================== */
  const jsonRecords = [];

  function jsonShapeText(data, depth = 0) {
    if (data == null) return String(data);
    if (Array.isArray(data)) {
      const sample = data.length && depth < 1 ? `(${jsonShapeText(data[0], depth + 1)})` : '';
      return `array[${data.length}]${sample}`;
    }
    if (typeof data === 'object') {
      const keys = Object.keys(data);
      const preview = keys.slice(0, 8).join(',');
      return `{${preview}${keys.length > 8 ? `,+${keys.length - 8}` : ''}}`;
    }
    return typeof data;
  }

  function maskSensitiveValue(key, val) {
    if (/uid|account|characterId|token|session|password|secret|authorization|cookie|email/i.test(key)) {
      return '…';
    }
    if (typeof val === 'string') {
      if (/invite|joinCode|partyCode|roomCode|shareCode|code$/i.test(key) && val.length >= 4) {
        return `[遮蔽:${val.length}碼]`;
      }
      if (val.length > 60) return `${val.slice(0, 32)}…(略)`;
    }
    return val;
  }

  function safeMaskJson(value, maxLen = 420) {
    try {
      const text = JSON.stringify(value, (k, v) => {
        if (k) return maskSensitiveValue(k, v);
        return v;
      });
      if (!text) return '';
      return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
    } catch (_) {
      return '(無法序列化)';
    }
  }

  function parseReqPayloadMeta(reqBodyText) {
    if (!reqBodyText || typeof reqBodyText !== 'string' || reqBodyText.length > 200000) return null;
    const t = reqBodyText.trimStart();
    if (t[0] !== '{' && t[0] !== '[') return null;
    try {
      const obj = JSON.parse(t);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { reqType: '', reqKeys: [], reqMasked: '' };
      return {
        reqType: typeof obj.type === 'string' ? obj.type : (typeof obj.action === 'string' ? obj.action : ''),
        reqKeys: Object.keys(obj),
        reqMasked: safeMaskJson(obj, 360),
        rawObj: obj
      };
    } catch (_) {
      return null;
    }
  }

  function recordProbeApi(method, pathname, reqMeta, data, shape) {
    try {
      if (!pathname.startsWith('/api/') && !/party|team|map|boss|combat|battle|patrol|hunt|travel|move|field|zone|social|dungeon|knowledge|quiz/i.test(pathname)) {
        return;
      }
      const reqType = reqMeta?.reqType || '';
      const isSync = reqType === 'sync';
      const syncHasInterestingReq = isSync && reqMeta?.rawObj && (
        reqMeta.rawObj.includeBossRespawns || reqMeta.rawObj.includeSocial ||
        Object.keys(reqMeta.rawObj).some(k => /party|team|map|boss|travel|patrol|hunt|combat|battle|zone|field/i.test(k) && reqMeta.rawObj[k])
      );
      const resInterestKeys = [];
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        Object.keys(data).forEach(k => {
          if (/boss|respawn|party|team|map|travel|move|combat|battle|patrol|hunt|field|zone|social|dungeon|invite|monster|enemy|enemies|hp|mp|knowledge|quiz/i.test(k) && data[k] != null) {
            resInterestKeys.push(k);
          }
        });
        if (data.character && typeof data.character === 'object') {
          Object.keys(data.character).forEach(k => {
            if (/boss|respawn|party|team|map|location|zone|field|combat|battle|patrol|hunt|invite|pot|auto|area/i.test(k) && data.character[k] != null) {
              resInterestKeys.push(`char.${k}`);
            }
          });
        }
      }
      const isInteresting = !isSync || syncHasInterestingReq || resInterestKeys.some(k => !/^char\.(map|hp|mp)$/i.test(k) && /boss|respawn|party|team|social|combat|battle|patrol|hunt|invite|travel|dungeon|knowledge|quiz/i.test(k));
      if (!isInteresting) return;

      const reqKeyStr = reqMeta?.reqKeys?.length ? reqMeta.reqKeys.slice(0, 12).join(',') : '';
      const sig = `${method}|${pathname}|${reqType}|${reqKeyStr}|${resInterestKeys.slice(0, 10).join(',')}`;
      const list = state.probe?.apiLog;
      if (!Array.isArray(list)) return;
      const hit = list.find(item => item.sig === sig);
      if (hit) {
        hit.count++;
        hit.lastAt = Date.now();
        hit.resMasked = safeMaskJson(data, 280);
        return;
      }
      if (list.length >= 40) list.shift();
      list.push({
        sig,
        method,
        pathname,
        reqType,
        reqKeys: reqMeta?.reqKeys || [],
        reqMasked: reqMeta?.reqMasked || '',
        shape,
        interestKeys: resInterestKeys.slice(0, 16),
        resMasked: safeMaskJson(data, 280),
        count: 1,
        lastAt: Date.now()
      });
    } catch (_) { /* ignore */ }
  }

  function recordJson(method, urlString, data, reqBodyText = '') {
    try {
      const url = new URL(urlString, window.location.href);
      if (url.origin !== window.location.origin) return;
      const shape = jsonShapeText(data);
      const queryKeys = [];
      url.searchParams.forEach((_, k) => {
        if (!queryKeys.includes(k)) queryKeys.push(k);
      });
      if (/exchange|trade|futures|perpetual|kline|ticker|candle|contract|leisure|crypto/i.test(url.pathname + ' ' + shape)) {
        try {
          const sampleEntry = `${method} ${url.pathname} ${shape}`;
          if (!state.ex.netSamples.includes(sampleEntry)) {
            state.ex.netSamples.push(sampleEntry);
            if (state.ex.netSamples.length > 25) state.ex.netSamples.shift();
          }
        } catch (_) { /* ignore */ }
      }
      const reqMeta = reqBodyText ? parseReqPayloadMeta(reqBodyText) : null;
      recordProbeApi(method, url.pathname, reqMeta, data, shape);

      const signature = `${method} ${url.pathname} ${shape}`;
      const existing = jsonRecords.find(r => r.signature === signature);
      if (existing) {
        existing.count++;
        return;
      }
      if (jsonRecords.length >= 60) return;
      jsonRecords.push({
        signature,
        method,
        pathname: url.pathname,
        queryKeys,
        shape,
        count: 1,
        equipmentLike:
          /equipmentBag|inventory|warehouseGear|bagOrder|market/i.test(shape) ||
          (/array\[\d+\]/.test(shape) &&
            /(name|title|item|uid)/i.test(shape) &&
            /(stat|attr|atk|def|level|rarity|equip|type|hp|mp)/i.test(shape))
      });
    } catch (_) { /* ignore */ }
  }

  function tryRecordJsonText(method, urlString, text, reqBodyText = '') {
    if (!text || text.length > 3000000) return;
    const trimmed = text.trimStart();
    if (trimmed[0] !== '{' && trimmed[0] !== '[') return;
    try {
      recordJson(method, urlString, JSON.parse(trimmed), reqBodyText);
    } catch (_) { /* ignore */ }
  }

  (function installJsonHooks() {
    let pageWin = window;
    try {
      if (typeof unsafeWindow !== 'undefined' && unsafeWindow) pageWin = unsafeWindow;
    } catch (_) { /* ignore */ }

    try {
      const origFetch = pageWin.fetch;
      if (origFetch && !origFetch.__szgHubHooked) {
        const hookedFetch = function (input, init) {
          const urlStr = typeof input === 'string' ? input : (input && input.url) || String(input);
          const method = (init && init.method) || (input && input.method) || 'GET';
          let reqBodyText = '';
          try {
            if (init && typeof init.body === 'string') reqBodyText = init.body;
          } catch (_) { /* ignore */ }
          return origFetch.apply(this, arguments).then(res => {
            try {
              res.clone().text().then(
                txt => tryRecordJsonText(String(method).toUpperCase(), urlStr, txt, reqBodyText),
                () => {}
              );
            } catch (_) { /* ignore */ }
            return res;
          });
        };
        hookedFetch.__szgHubHooked = true;
        pageWin.fetch = hookedFetch;
      }
    } catch (_) { /* ignore */ }

    try {
      const XHR = pageWin.XMLHttpRequest;
      if (XHR && XHR.prototype && !XHR.prototype.__szgHubHooked) {
        const origOpen = XHR.prototype.open;
        const origSend = XHR.prototype.send;
        XHR.prototype.open = function (method, url) {
          this.__szgHubMethod = String(method || 'GET').toUpperCase();
          this.__szgHubUrl = url;
          return origOpen.apply(this, arguments);
        };
        XHR.prototype.send = function (body) {
          try {
            this.__szgHubReqBody = typeof body === 'string' ? body : '';
          } catch (_) {
            this.__szgHubReqBody = '';
          }
          this.addEventListener('load', () => {
            try {
              if (this.responseType === '' || this.responseType === 'text') {
                tryRecordJsonText(this.__szgHubMethod || 'GET', this.__szgHubUrl, this.responseText, this.__szgHubReqBody || '');
              } else if (this.responseType === 'json' && this.response) {
                recordJson(this.__szgHubMethod || 'GET', this.__szgHubUrl, this.response, this.__szgHubReqBody || '');
              }
            } catch (_) { /* ignore */ }
          });
          return origSend.apply(this, arguments);
        };
        XHR.prototype.__szgHubHooked = true;
      }
    } catch (_) { /* ignore */ }

    try {
      const OrigWS = pageWin.WebSocket;
      if (OrigWS && !OrigWS.__szgHubHooked) {
        const HookedWS = function (url, protocols) {
          const ws = protocols ? new OrigWS(url, protocols) : new OrigWS(url);
          ws.addEventListener('message', ev => {
            if (typeof ev.data === 'string') tryRecordJsonText('WS', url, ev.data);
          });
          return ws;
        };
        HookedWS.prototype = OrigWS.prototype;
        ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(k => { HookedWS[k] = OrigWS[k]; });
        HookedWS.__szgHubHooked = true;
        pageWin.WebSocket = HookedWS;
      }
    } catch (_) { /* ignore */ }
  })();

  /* ==========================================================================
   * 4. 基礎工具與擬人節奏
   * ========================================================================== */
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
  const compact = s => String(s || '').replace(/\s+/g, '');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  function escapeHtml(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toggleInList(list, value) {
    const idx = list.indexOf(value);
    if (idx === -1) list.push(value);
    else list.splice(idx, 1);
    return list;
  }

  function normalizeStatName(name) {
    return STAT_ALIASES[name] || name;
  }

  function toFiniteInt(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
    if (typeof val === 'string' && /^\s*-?\d+\s*$/.test(val)) return parseInt(val.trim(), 10);
    return null;
  }

  function parseNumber(s) {
    if (s == null) return null;
    const m = String(s).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }

  function formatNumber(n) {
    if (n == null || Number.isNaN(Number(n))) return '—';
    return Number(n).toLocaleString('zh-TW');
  }

  function formatCompactPrice(n) {
    if (n == null || Number.isNaN(Number(n))) return '—';
    if (n >= 100000000) return `${Math.round(n / 10000000) / 10}億`;
    if (n >= 10000) return `${Math.round(n / 1000) / 10}萬`;
    return formatNumber(n);
  }

  function statsToText(stats) {
    const keys = Object.keys(stats || {});
    return keys.length ? keys.map(k => `${k} ${stats[k]}`).join('・') : '無素質資料';
  }

  function statsSignature(stats) {
    return Object.keys(stats || {}).sort().map(k => `${k}=${stats[k]}`).join('|');
  }

  function sortAttrNames(names) {
    return names.slice().sort((a, b) => {
      const ia = KNOWN_STATS.indexOf(a);
      const ib = KNOWN_STATS.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  }

  function floatValueText(v) {
    if (v == null) return '不限';
    return v > 0 ? `+${v}` : String(v);
  }

  function weaponFloatsText() {
    if (!settings.weaponFloats.length) return '不限';
    return `只查 ${settings.weaponFloats.slice().sort((a, b) => a - b).map(floatValueText).join('、')}`;
  }

  function humanDelay(min, max) {
    let ms = min + Math.random() * (max - min);
    if (Math.random() < 0.18) ms += 1000 + Math.random() * 2200;
    return sleep(Math.round(ms));
  }

  function paceDelay(min, max) {
    if (settings.querySpeed === 'none') return sleep(0);
    if (settings.querySpeed === 'smooth') {
      return sleep(Math.round(800 + Math.random() * 700));
    }
    if (settings.querySpeed === 'fast') {
      return humanDelay(Math.round(min * 0.4), Math.round(max * 0.4));
    }
    return humanDelay(min, max);
  }

  function waitFor(fn, timeoutMs = 8000, throwOnTimeout = false) {
    return new Promise((resolve, reject) => {
      const t0 = Date.now();
      (function check() {
        if (state.stop) {
          return throwOnTimeout ? reject(new Error('使用者停止')) : resolve(null);
        }
        try {
          const val = fn();
          if (val) return resolve(val);
        } catch (_) { /* ignore */ }
        if (Date.now() - t0 > timeoutMs) {
          return throwOnTimeout ? reject(new Error('等待遊戲介面逾時')) : resolve(null);
        }
        setTimeout(check, 250);
      })();
    });
  }

  /* ==========================================================================
   * 5. 安全 DOM 互動與文字解析（修正穿戴需求干擾與半形管線符號）
   * ========================================================================== */
  function inPanel(el) {
    return !!(el && el.closest && el.closest(`#${ROOT_ID}`));
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isForbiddenName(name) {
    const n = norm(name);
    return FORBIDDEN_CLICKS.includes(n) || FORBIDDEN_NAME_RE.test(n);
  }

  function allButtons(root) {
    const scope = root || document;
    return Array.from(scope.querySelectorAll('button, [role="button"]')).filter(el => !inPanel(el));
  }

  function buttonName(el) {
    return norm(el.getAttribute('aria-label') || el.textContent || '');
  }

  function findButton(text, root) {
    return allButtons(root).find(b => buttonName(b) === text || norm(b.textContent) === text) || null;
  }

  function findButtonStartsWith(prefix, root) {
    return allButtons(root).find(b => buttonName(b).startsWith(prefix)) || null;
  }

  function findButtonIncludes(fragment, root) {
    return allButtons(root).find(
      b => buttonName(b).includes(fragment) || norm(b.textContent).includes(fragment)
    ) || null;
  }

  function findHeading(text) {
    const headings = document.querySelectorAll('h1, h2, h3, h4, [role="heading"]');
    let fallback = null;
    for (const h of headings) {
      if (inPanel(h)) continue;
      const ht = norm(h.textContent);
      if (ht === text) return h;
      if (!fallback && ht.includes(text) && ht.length <= text.length + 6) fallback = h;
    }
    return fallback;
  }

  function clickEl(el) {
    if (!el) throw new Error('找不到要點擊的控制項');
    const name = buttonName(el);
    if (isForbiddenName(name)) throw new Error(`安全攔截：拒絕點擊「${name}」`);
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (_) { /* ignore */ }
    el.click();
  }

  function clickWithPointerSequence(el) {
    if (!el) return;
    const name = buttonName(el);
    if (isForbiddenName(name)) throw new Error(`安全攔截：拒絕點擊「${name}」`);
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (_) { /* ignore */ }
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(type => {
      try {
        el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
      } catch (_) { /* ignore */ }
    });
    el.click();
  }

  function clickText(text) {
    const els = document.querySelectorAll('button, a, [role="tab"]');
    for (const el of els) {
      if (inPanel(el)) continue;
      if (norm(el.textContent) === text) {
        el.click();
        return true;
      }
    }
    return false;
  }

  function setInputValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(input, String(value));
    else input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setSelectByText(select, labelText) {
    if (!select) return false;
    const opt = Array.from(select.options || []).find(o => norm(o.textContent) === labelText);
    if (!opt) return false;
    select.value = opt.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  async function typeInputHuman(input, text) {
    setInputValue(input, '');
    for (const ch of String(text)) {
      await humanDelay(90, 240);
      setInputValue(input, input.value + ch);
    }
    await humanDelay(500, 1100);
  }

  // v1.1 修正：先切掉「目前穿戴／換裝差值」避免誤讀身上裝備的剩餘卷軸；
  // 不切掉半形 |，因為「成功強化 0 次 | 剩餘卷軸 7 次」與「物攻 94 | 穿戴需求... · 剩 7 格」都在 | 後方。
  function parseScrolls(text) {
    let s = String(text || '');
    ['目前穿戴', '換裝差值', '出售價格'].forEach(marker => {
      const idx = s.indexOf(marker);
      if (idx !== -1) s = s.slice(0, idx);
    });
    const m =
      s.match(/剩餘卷軸\s*[:：]?\s*(\d+)\s*次?/) ||
      s.match(/可升級次數\s*[:：]?\s*(\d+)\s*次?/) ||
      s.match(/剩餘強化次數\s*[:：]?\s*(\d+)/) ||
      s.match(/剩\s*(\d+)\s*格/);
    return m ? parseInt(m[1], 10) : null;
  }

  function parseStatsTable(root) {
    const tables = (root || document).querySelectorAll('table');
    for (const table of tables) {
      if (inPanel(table)) continue;
      const rows = table.querySelectorAll('tr');
      if (!rows.length) continue;
      const headers = rows[0].querySelectorAll('th, td');
      let currentIdx = -1;
      headers.forEach((h, idx) => {
        const t = norm(h.textContent);
        if (t === '總計' || t === '目前' || t === '合計') currentIdx = idx;
      });
      if (currentIdx === -1) continue;
      const stats = {};
      for (let r = 1; r < rows.length; r++) {
        const cells = rows[r].querySelectorAll('th, td');
        if (cells.length <= currentIdx) continue;
        const ability = norm(cells[0].textContent);
        const value = parseNumber(cells[currentIdx].textContent);
        if (ability && value != null) stats[normalizeStatName(ability)] = value;
      }
      if (Object.keys(stats).length) return stats;
    }
    return null;
  }

  // v1.1 修正：截斷半形 |、全形 ｜、穿戴需求、目前穿戴、換裝差值，並剔除「力量 280（含裝備）」類型的穿戴門檻文字
  function parseStatsSummary(text) {
    let segment = String(text || '');
    ['目前穿戴', '換裝差值', '穿戴需求', '出售價格', '賣家：', '成功強化', '剩餘卷軸'].forEach(marker => {
      const idx = segment.indexOf(marker);
      if (idx !== -1) segment = segment.slice(0, idx);
    });

    // 若含有管線符號（市場卡片格式：物攻 94 | 穿戴需求：...），只保留左側素質區段
    const pipeMatch = segment.match(/[|｜]/);
    if (pipeMatch && pipeMatch.index > 0) {
      segment = segment.slice(0, pipeMatch.index);
    }

    // 剔除背包頂部的穿戴需求（例如「力量 280（含裝備）」），避免誤判成裝備附加屬性
    segment = segment
      .replace(/(?:力量|敏捷|智力|幸運|人氣|等級)\s*[:：]?\s*\d+\s*[（(][^）)]*含裝備[^）)]*[）)]/g, ' ')
      .replace(/攻擊速度\s*[:：]?\s*[^\s·|｜]+/g, ' ');

    let sectionCut = -1;
    ['基礎屬性', '能力明細'].forEach(marker => {
      const idx = segment.indexOf(marker);
      if (idx !== -1 && (sectionCut === -1 || idx < sectionCut)) sectionCut = idx;
    });
    if (sectionCut > 0) {
      const head = segment.slice(0, sectionCut);
      const headHasStat = KNOWN_STATS.some(name => new RegExp(`${name}\\s*[:：]?\\s*\\+?-?\\d`).test(head));
      if (headHasStat) segment = head;
    }

    const stats = {};
    KNOWN_STATS.forEach(name => {
      const key = normalizeStatName(name);
      const totalMatch = segment.match(new RegExp(`總計\\s*${name}\\s*[:：]?\\s*\\+?(-?\\d+(?:\\.\\d+)?)`));
      if (totalMatch) {
        stats[key] = parseFloat(totalMatch[1]);
        return;
      }
      if (stats[key] != null) return;
      const re = new RegExp(`${name}\\s*[:：]?\\s*\\+?(-?\\d+(?:\\.\\d+)?)`, 'g');
      let m;
      let sum = 0;
      let count = 0;
      while ((m = re.exec(segment)) !== null) {
        if (segment.slice(Math.max(0, m.index - 2), m.index) === '總計') continue;
        sum += parseFloat(m[1]);
        count++;
      }
      if (count) stats[key] = sum;
    });
    return Object.keys(stats).length ? stats : null;
  }

  function marketSearchInput() {
    const inputs = document.querySelectorAll('input');
    for (const input of inputs) {
      if (inPanel(input)) continue;
      const ph = input.getAttribute('placeholder') || '';
      const lab = input.getAttribute('aria-label') || '';
      if (lab === '搜尋市場' || ph.includes('輸入商品名稱')) return input;
    }
    return null;
  }

  function pageMarkersPresent(pageName) {
    if (findHeading(pageName)) return true;
    for (const el of document.querySelectorAll('[aria-label]')) {
      if (!inPanel(el) && norm(el.getAttribute('aria-label')) === pageName) return true;
    }
    if (pageName === '背包') {
      if (findHeading('裝備格子')) return true;
      if (document.querySelector('[role="tabpanel"][aria-label="裝備道具"]')) return true;
      for (const inp of document.querySelectorAll('input')) {
        if (inPanel(inp)) continue;
        const ph = inp.getAttribute('placeholder') || '';
        const lab = inp.getAttribute('aria-label') || '';
        if (ph.includes('搜尋背包') || ph.includes('輸入部分道具名稱') || lab === '搜尋道具') return true;
      }
      for (const s of document.querySelectorAll('summary')) {
        if (!inPanel(s) && norm(s.textContent).startsWith('目前穿戴')) return true;
      }
    }
    if (pageName === '自由市場') {
      if (findButton('逛攤位') || marketSearchInput()) return true;
    }
    return false;
  }

  function findNavButton(pageName) {
    const candidates = document.querySelectorAll('button, a, [role="button"], [role="tab"], summary, [onclick]');
    let best = null;
    let bestScore = Infinity;
    for (const el of candidates) {
      if (inPanel(el)) continue;
      const name = norm(el.getAttribute('aria-label') || el.textContent || '');
      if (!name || !name.includes(pageName) || name.length > pageName.length + 8) continue;
      if (/前往|整理|搜尋|掃描|查價/.test(name)) continue;
      if (FORBIDDEN_CLICKS.includes(name)) continue;
      let score = name === pageName ? 0 : name.startsWith(pageName) ? 1 : name.endsWith(pageName) ? 2 : 3;
      if (el.closest('nav, [role="navigation"]')) score -= 10;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }

  async function ensurePage(pageName) {
    if (pageMarkersPresent(pageName)) return true;
    const nav = findNavButton(pageName);
    if (!nav) return false;
    clickEl(nav);
    const ok = await waitFor(() => pageMarkersPresent(pageName), 6000);
    return !!ok;
  }

  function findDetailCloseButton() {
    for (const btn of allButtons()) {
      const aria = norm(btn.getAttribute('aria-label') || '');
      const text = norm(btn.textContent || '');
      if (aria === '關閉視窗' || aria === '關閉' || text === '×' || text === '✕' || text === '✖') {
        return btn;
      }
    }
    return null;
  }

  function detailContainer(closeBtn) {
    const dialog = closeBtn?.closest?.('[role="dialog"], dialog');
    if (dialog) return dialog;
    let el = closeBtn;
    let best = null;
    for (let i = 0; i < 14 && el && el !== document.body; i++) {
      el = el.parentElement;
      if (!el) break;
      const txt = el.textContent || '';
      if (txt.includes('能力明細') || txt.includes('剩餘卷軸')) {
        if (!best || txt.length < (best.textContent || '').length) best = el;
      }
    }
    return best || document.body;
  }

  function currentDetail() {
    const closeBtn = findDetailCloseButton();
    if (!closeBtn) return null;
    const container = detailContainer(closeBtn);
    const stats = parseStatsTable(container) || parseStatsSummary(container.textContent);
    return { closeBtn, container, stats };
  }

  async function closeDetail() {
    const detail = currentDetail();
    const closeBtn = detail?.closeBtn || findDetailCloseButton();
    if (!closeBtn) return true;
    const isGone = () => (!closeBtn.isConnected || !isVisible(closeBtn)) ? true : null;
    try { clickEl(closeBtn); } catch (_) { /* ignore */ }
    if (await waitFor(isGone, 1200)) return true;
    if (closeBtn.isConnected) {
      try { clickWithPointerSequence(closeBtn); } catch (_) { /* ignore */ }
    }
    try {
      document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    } catch (_) { /* ignore */ }
    return !!(await waitFor(isGone, 1200));
  }

  function backpackCandidates(includeEquipped) {
    const gridHeading = findHeading('裝備格子');
    const gridPanel = document.querySelector('[role="tabpanel"][aria-label="裝備道具"]');
    const pool = gridPanel && !includeEquipped ? allButtons(gridPanel) : allButtons();
    const candidates = [];
    let skippedEmpty = 0;

    pool.forEach(btn => {
      const aria = norm(btn.getAttribute('aria-label') || '');
      const img = btn.querySelector('img');
      const imgAlt = img ? norm(img.getAttribute('alt') || '') : '';
      const text = norm(btn.textContent || '');
      const rawName = aria || imgAlt || text;
      if (!rawName || EMPTY_SLOT_RE.test(rawName) || EMPTY_SLOT_RE.test(text)) {
        skippedEmpty++;
        return;
      }
      if (UI_BUTTON_NAMES.includes(rawName) || UI_BUTTON_NAMES.includes(text)) return;
      if (btn.closest('nav')) return;
      if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
      if (/^\d+$/.test(rawName)) return;

      const equippedMatch = rawName.match(/^[^：:]{1,8}[：:]\s*(.+)$/);
      const afterGrid = gridHeading
        ? !!(gridHeading.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)
        : true;

      if (equippedMatch && !afterGrid) {
        if (includeEquipped && !ACTION_NAME_RE.test(equippedMatch[1])) {
          candidates.push({ el: btn, name: norm(equippedMatch[1]), equipped: true });
        }
        return;
      }
      if (gridHeading && !afterGrid) return;
      if (ACTION_NAME_RE.test(rawName) || isForbiddenName(rawName)) return;
      if (!img && !aria && text.length > 40) return;
      candidates.push({ el: btn, name: rawName, equipped: false });
    });

    candidates.skippedEmpty = skippedEmpty;
    return candidates;
  }

  /* ==========================================================================
   * 6. 裝備／消耗／卷軸統一解析與浮動篩選引擎
   * ========================================================================== */
  function classifyType(type) {
    const t = String(type || '').trim();
    const lower = t.toLowerCase();
    if (WEAPON_TYPES[t]) return { category: 'weapon', part: WEAPON_TYPES[t] };
    if (ARMOR_TYPES[t]) return { category: 'armor', part: ARMOR_TYPES[t] };
    if (WEAPON_TYPES[lower]) return { category: 'weapon', part: WEAPON_TYPES[lower] };
    if (ARMOR_TYPES[lower]) return { category: 'armor', part: ARMOR_TYPES[lower] };
    return { category: 'other', part: t || '其他' };
  }

  // 統一讀取「剩餘可升級次數（卷軸）」；不寫死武器/防具最大次數，完全依各裝備實際數值計算
  function extractScrolls(primary, secondary = null, definition = null) {
    const containers = [
      primary,
      primary?.stats,
      primary?.meta,
      secondary,
      secondary?.meta
    ].filter(obj => obj && typeof obj === 'object');

    for (const obj of containers) {
      for (const field of SCROLL_FIELDS) {
        const val = toFiniteInt(obj[field]);
        if (val != null && val >= 0) return val;
      }
    }

    // 備援：若有最大可升級次數與已使用次數，動態相減
    const maxCandidates = [
      primary?.maxSlots, primary?.totalSlots, primary?.baseSlots,
      definition?.slots, definition?.maxSlots, definition?.meta?.slots, definition?.meta?.tuc
    ];
    const usedCandidates = [
      primary?.usedSlots, primary?.scrollsUsed, primary?.upgradesUsed, primary?.enhanceUsed
    ];
    let maxS = null;
    for (const m of maxCandidates) {
      const v = toFiniteInt(m);
      if (v != null && v >= 0) { maxS = v; break; }
    }
    let usedS = null;
    for (const u of usedCandidates) {
      const v = toFiniteInt(u);
      if (v != null && v >= 0) { usedS = v; break; }
    }
    if (maxS != null && usedS != null) return Math.max(0, maxS - usedS);

    // 最後嘗試從文字摘要抓取（例如「剩 7 格」或「剩餘卷軸 7 次」）
    for (const txt of [primary?.summary, primary?.desc, secondary?.summary, secondary?.description]) {
      if (typeof txt === 'string') {
        const parsed = parseScrolls(txt);
        if (parsed != null) return parsed;
      }
    }
    return null;
  }

  function extractStatsFromObject(obj) {
    const stats = {};
    if (!obj || typeof obj !== 'object') return stats;
    Object.keys(obj).forEach(field => {
      // 明確排除穿戴需求欄位（reqStr / reqDex / reqLevel 等）
      if (/^req/i.test(field)) return;
      const value = obj[field];
      if (typeof value !== 'number' || !Number.isFinite(value)) return;
      const mapped = STAT_FIELD_MAP[field] ||
        GEAR_STAT_NAMES[field] ||
        (KNOWN_STATS.includes(field) ? normalizeStatName(field) : null);
      if (mapped) stats[mapped] = value;
    });
    return stats;
  }

  // 取得實例目前素質（含卷軸強化），優先序：totalStats > currentStats > stats > attributes > 頂層欄位
  function extractItemStats(item, definition) {
    const candidates = [
      item?.totalStats,
      item?.currentStats,
      item?.stats,
      item?.attributes,
      item?.bonusStats,
      item?.additionalStats,
      item
    ];
    for (const c of candidates) {
      const s = extractStatsFromObject(c);
      if (Object.keys(s).length) return s;
    }
    if (definition) {
      for (const c of [definition.stats, definition.attributes, definition.baseStats, definition]) {
        const s = extractStatsFromObject(c);
        if (Object.keys(s).length) return s;
      }
    }
    return {};
  }

  function looksLikeEquipment(raw) {
    if (!raw || typeof raw !== 'object') return false;
    if (raw.stats || raw.baseStats || raw.cleanStats || raw.totalStats) return true;
    return classifyType(raw.type).category !== 'other';
  }

  function maskSample(value) {
    try {
      const text = JSON.stringify(value, (k, v) => {
        if (/uid|account|characterId|token|session/i.test(k)) return '…';
        if (typeof v === 'string' && v.length > 80) return `${v.slice(0, 40)}…(略)`;
        return v;
      });
      return text && text.length > 1600 ? `${text.slice(0, 1600)}…` : text;
    } catch (_) {
      return '(無法序列化)';
    }
  }

  function bagItemCategory(item) {
    if (!item) return 'etc';
    if (item.special) return 'special';
    const prefix = Math.floor((item.id || 0) / 1000000);
    if (item.type === '消耗' || item.type === '卷軸' || item.use || prefix === 2) return 'consume';
    if (prefix === 3) return 'setup';
    if (prefix === 5) return 'cash';
    return 'etc';
  }

  function entryTypeValues(raw, definition) {
    const values = [];
    [raw, definition].forEach(obj => {
      if (!obj || typeof obj !== 'object') return;
      ['category', 'tab', 'kind', 'itemType', 'type', 'bagType', 'inventoryType', 'group'].forEach(field => {
        if (typeof obj[field] === 'string' && obj[field]) values.push(`${field}=${obj[field]}`);
      });
    });
    return values;
  }

  function isConsumableEntry(raw, definition, source) {
    if (definition) return bagItemCategory(definition) === 'consume';
    const vals = entryTypeValues(raw, definition).map(v => v.split('=')[1]);
    if (vals.some(v => CONSUMABLE_TYPE_RE.test(v))) return true;
    if (vals.some(v => NON_CONSUMABLE_TYPE_RE.test(v))) return false;
    return source === 'consumables' || source === 'useItems';
  }

  function itemsFromGameState(gameState) {
    const character = gameState?.data?.character;
    if (!character) return null;

    const definitions = gameState.catalog?.equipment || {};
    const equippedUids = new Set();
    if (character.gear && typeof character.gear === 'object') {
      Object.values(character.gear).forEach(g => { if (g?.uid) equippedUids.add(g.uid); });
    }

    const defValues = Object.values(definitions);
    const toItem = (raw, equipped) => {
      let def = definitions[raw.key] || null;
      if (!def) {
        def = defValues.find(c =>
          c && ((raw.itemId != null && c.id != null && String(c.id) === String(raw.itemId)) ||
            (raw.name && c.name === raw.name))
        ) || null;
      }
      const scrolls = extractScrolls(raw, null, def);
      let baseStats = null;
      for (const src of [raw.baseStats, raw.cleanStats, def?.baseStats, def?.stats, def?.cleanStats]) {
        const extracted = extractStatsFromObject(src);
        if (Object.keys(extracted).length) { baseStats = extracted; break; }
      }
      return {
        uid: raw.uid || null,
        name: def?.name || raw.name || raw.key || '(未知裝備)',
        type: raw.type || def?.type || '',
        icon: raw.icon || def?.icon || null,
        baseStats,
        stats: extractItemStats(raw, def),
        scrolls,
        enhanced: typeof raw.successes === 'number' ? raw.successes
          : typeof raw.enhance === 'number' ? raw.enhance
          : typeof raw.enhancement === 'number' ? raw.enhancement : null,
        sellPrice: def?.meta ? (def.meta.price || 0) : null,
        reqLevel: def?.meta ? def.meta.reqLevel : null,
        equipped: !!equipped,
        _rawKey: raw.key || null,
        _defFound: !!def
      };
    };

    const items = [];
    const seenUids = new Set();
    EQUIPMENT_ARRAY_FIELDS.forEach(field => {
      const arr = character[field];
      if (!Array.isArray(arr)) return;
      let taken = 0;
      arr.forEach(raw => {
        if (!looksLikeEquipment(raw)) return;
        if (raw.uid && seenUids.has(raw.uid)) return;
        if (raw.uid) seenUids.add(raw.uid);
        const item = toItem(raw, raw.uid && equippedUids.has(raw.uid));
        item.source = field;
        items.push(item);
        taken++;
      });
      if (taken) addLog(`裝備來源 ${field}：讀取 ${taken} 件`);
    });
    return items.length ? items : null;
  }

  function consumablesFromGameState(gameState) {
    const character = gameState?.data?.character;
    if (!character) return [];

    const toIndex = src => {
      const idx = {};
      if (Array.isArray(src)) {
        src.forEach(def => { if (def && (def.key || def.id)) idx[def.key || def.id] = def; });
      } else if (src && typeof src === 'object') {
        Object.keys(src).forEach(k => { idx[k] = src[k]; });
      }
      return idx;
    };

    const catalog = gameState.catalog || {};
    const itemDefs = toIndex(catalog.items);
    const equipDefs = toIndex(catalog.equipment);
    const consumableDefs = toIndex(catalog.consumables);

    const map = {};
    const list = [];
    const addEntry = (raw, source) => {
      if (!raw || typeof raw !== 'object' || looksLikeEquipment(raw)) return 0;
      const def = itemDefs[raw.key] || consumableDefs[raw.key] || equipDefs[raw.key] || null;
      if (!isConsumableEntry(raw, def, source)) return 0;
      const name = raw.name || def?.name || raw.key;
      if (!name || name === '楓幣' || name === '商城點數') return 0;
      let qty = null;
      for (const f of ['qty', 'quantity', 'count', 'amount', 'stack', 'num']) {
        if (typeof raw[f] === 'number') { qty = raw[f]; break; }
      }
      if (qty == null) qty = 1;
      if (qty <= 0) return 0;
      if (!map[name]) {
        const defType = def?.type || raw.type || '';
        map[name] = {
          name,
          qty: 0,
          icon: raw.icon || def?.icon || null,
          source,
          category: /卷軸|scroll/i.test(String(defType)) ? 'scroll' : 'consumable',
          itemKey: raw.key || null,
          itemId: def?.id || raw.itemId || null,
          maxQty: def?.max === 99999 ? 99999 : 999
        };
        list.push(map[name]);
      }
      map[name].qty += qty;
      return 1;
    };

    let used = false;
    CONSUMABLE_ARRAY_FIELDS.forEach(field => {
      if (used) return;
      let arr = character[field];
      if (arr && !Array.isArray(arr) && typeof arr === 'object') {
        arr = Object.keys(arr).map(k => typeof arr[k] === 'number' ? { key: k, qty: arr[k] } : { key: k, ...arr[k] });
      }
      if (!Array.isArray(arr)) return;
      let taken = 0;
      arr.forEach(raw => { taken += addEntry(raw, field); });
      if (taken) {
        used = true;
        addLog(`消耗來源 ${field}：讀取 ${taken} 筆`);
      }
    });

    if (!list.length && Array.isArray(gameState.data?.tradeEligible?.items)) {
      gameState.data.tradeEligible.items.forEach(raw => addEntry(raw, 'tradeEligible.items'));
    }
    list.sort((a, b) => b.qty - a.qty);
    return list;
  }

  function buildKinds(items) {
    const map = {};
    const kinds = [];
    items.forEach(item => {
      if (!map[item.name]) {
        const cls = classifyType(item.type);
        map[item.name] = {
          name: item.name,
          type: item.type || '',
          icon: item.icon || null,
          category: cls.category,
          part: cls.part,
          count: 0,
          sellPrice: item.sellPrice,
          reqLevel: item.reqLevel,
          attrNames: [],
          items: [],
          combos: {}
        };
        kinds.push(map[item.name]);
      }
      const kind = map[item.name];
      if (!kind.icon && item.icon) kind.icon = item.icon;
      kind.count++;
      kind.items.push(item);
      Object.keys(item.stats).forEach(n => {
        if (!kind.attrNames.includes(n)) kind.attrNames.push(n);
      });
      kind.combos[`${statsSignature(item.stats)}||${item.scrolls}`] = true;
    });
    kinds.forEach(k => {
      k.attrNames = sortAttrNames(k.attrNames);
      k.groupCount = Object.keys(k.combos).length;
      delete k.combos;
    });
    kinds.sort((a, b) => {
      const ca = CATEGORY_ORDER.indexOf(a.category);
      const cb = CATEGORY_ORDER.indexOf(b.category);
      return ca !== cb ? ca - cb : b.count - a.count;
    });
    return kinds;
  }

  function itemGroupKey(item) {
    return `${item.name}|${statsSignature(item.stats)}|${item.scrolls}`;
  }

  function kindIncluded(kind) {
    return settings.kindOn.includes(kind.name);
  }

  function kindForced(kind) {
    return settings.kindForce.includes(kind.name);
  }

  function itemForced(kind, item) {
    return kindForced(kind) || settings.kindForceGroups.includes(itemGroupKey(item));
  }

  function clearGroupOff(kind) {
    const keys = new Set(kind.items.map(itemGroupKey));
    const uids = new Set(kind.items.map(it => it.uid).filter(Boolean));
    settings.groupOff = settings.groupOff.filter(k => !keys.has(k));
    settings.itemOff = settings.itemOff.filter(u => !uids.has(u));
  }

  function setAllGroupOff(kind) {
    kind.items.forEach(it => {
      const k = itemGroupKey(it);
      if (!settings.groupOff.includes(k)) settings.groupOff.push(k);
      if (it.uid && !settings.itemOff.includes(it.uid)) settings.itemOff.push(it.uid);
    });
  }

  function kindSelectedAttrs(kind) {
    if (kind.category === 'armor') {
      if (!Array.isArray(settings.kindAttrs[kind.name])) settings.kindAttrs[kind.name] = [];
      return settings.kindAttrs[kind.name].filter(n => kind.attrNames.includes(n));
    }
    let saved = settings.kindAttrs[kind.name];
    if ((kind.part === '短杖' || kind.part === '法杖') &&
        !settings.staffMigrated.includes(kind.name) &&
        kind.attrNames.includes('魔攻')) {
      settings.staffMigrated.push(kind.name);
      if (Array.isArray(saved) && saved.length === 1 && saved[0] === '物攻') {
        saved = ['魔攻'];
        settings.kindAttrs[kind.name] = saved;
      }
      saveSettings();
    }
    if (!Array.isArray(saved) || !saved.length) {
      const preferred = (kind.part === '短杖' || kind.part === '法杖') ? '魔攻' : '物攻';
      const fallback = preferred === '魔攻' ? '物攻' : '魔攻';
      saved = kind.attrNames.includes(preferred) ? [preferred]
        : kind.attrNames.includes(fallback) ? [fallback] : [];
      settings.kindAttrs[kind.name] = saved;
    }
    return saved.filter(n => kind.attrNames.includes(n));
  }

  function itemFloat(item, selected) {
    if (!selected.length || !item.baseStats || !Object.keys(item.baseStats).length) return null;
    const diffs = selected.map(name => (item.stats[name] ?? 0) - (item.baseStats[name] ?? 0));
    return { total: diffs[0], diffs };
  }

  function floatMatches(f, category, selected) {
    if (category !== 'weapon') return true;
    if (!settings.weaponFloats.length) return true;
    if (!selected || !selected.length) return true;
    if (!f) return false;
    return settings.weaponFloats.includes(f.total);
  }

  function kindFloatInfo(kind) {
    const selected = kindSelectedAttrs(kind);
    let matched = 0;
    let matchedAll = 0;
    let forced = 0;
    let maxFloat = null;
    kind.items.forEach(item => {
      const f = itemFloat(item, selected);
      if (f && (maxFloat == null || f.total > maxFloat)) maxFloat = f.total;
      if (floatMatches(f, kind.category, selected)) matchedAll++;
      if (!kindIncluded(kind)) return;
      if (settings.groupOff.includes(itemGroupKey(item))) return;
      if (item.uid && settings.itemOff.includes(item.uid)) return;
      if (itemForced(kind, item)) forced++;
      if (floatMatches(f, kind.category, selected)) matched++;
    });
    return { matched, matchedAll, forced, maxFloat };
  }

  function floatDistribution(category) {
    const pending = state.pending;
    const buckets = {};
    let matched = 0;
    let total = 0;
    if (!pending) return { buckets, matched: 0, total: 0 };
    pending.kinds.forEach(kind => {
      if (category && kind.category !== category) return;
      const selected = kindSelectedAttrs(kind);
      kind.items.forEach(item => {
        total++;
        const f = itemFloat(item, selected);
        const key = f ? String(f.total) : 'unknown';
        buckets[key] = (buckets[key] || 0) + 1;
        if (kindIncluded(kind) &&
            !settings.groupOff.includes(itemGroupKey(item)) &&
            !(item.uid && settings.itemOff.includes(item.uid)) &&
            (itemForced(kind, item) || floatMatches(f, kind.category, selected))) {
          matched++;
        }
      });
    });
    return { buckets, matched, total };
  }

  function autoSelectFloatKinds() {
    if (!state.pending) return 0;
    let added = 0;
    state.pending.kinds.forEach(kind => {
      if (kind.category !== 'weapon') return;
      const selected = kindSelectedAttrs(kind);
      const hasMatch = !settings.weaponFloats.length ||
        kind.items.some(item => floatMatches(itemFloat(item, selected), kind.category, selected));
      if (hasMatch) {
        if (!settings.kindOn.includes(kind.name)) {
          settings.kindOn.push(kind.name);
          added++;
        }
        clearGroupOff(kind);
      }
    });
    saveSettings();
    return added;
  }

  function selectedConsumables() {
    if (!state.pending?.consumables) return [];
    return state.pending.consumables.filter(it => settings.consumableOn.includes(it.name));
  }

  function buildCompareGroups(kinds) {
    const groups = [];
    kinds.forEach(kind => {
      if (!kindIncluded(kind)) return;
      const selected = kindSelectedAttrs(kind);
      const map = {};
      kind.items.forEach(item => {
        if (settings.groupOff.includes(itemGroupKey(item))) return;
        if (item.uid && settings.itemOff.includes(item.uid)) return;
        const f = itemFloat(item, selected);
        if (!itemForced(kind, item) && !floatMatches(f, kind.category, selected)) return;
        const tuple = selected.map(n => item.stats[n] ?? 0);
        const key = `${kind.name}||${tuple.join(',')}||scrolls=${item.scrolls}||float=${f ? f.diffs.join(',') : 'unknown'}`;
        if (!map[key]) {
          const stats = {};
          selected.forEach((n, i) => { stats[n] = tuple[i]; });
          map[key] = {
            key, name: kind.name, icon: kind.icon || null,
            category: kind.category, part: kind.part,
            selected: selected.slice(), stats, scrolls: item.scrolls,
            floatTotal: f ? f.total : null, floatDiffs: f ? f.diffs : null,
            sellPrice: kind.sellPrice, count: 0, uids: []
          };
          groups.push(map[key]);
        }
        map[key].count++;
        if (item.uid) map[key].uids.push(item.uid);
      });
    });
    return groups;
  }

  // v1.3.4 修正：改為「逐組數值獨立查詢」，不再把同名不同數值（如物攻 100 與物攻 93）合併取最小值查詢，
  // 避免熱門裝備第 1 頁全被低數值便宜貨塞滿，導致高浮動裝備漏抓或降階基準錯誤。
  // 只有「品名＋可升級次數＋伺服器篩選條件完全相同」的組合才會共用同一次查詢。
  function buildGroupConditions(group) {
    const hasPositiveScrolls = group.scrolls != null && group.scrolls > 0;
    const statLimit = hasPositiveScrolls ? 1 : 2;
    const conditions = [];

    (group.selected || []).forEach(name => {
      if (conditions.length >= statLimit) return;
      const filterKey = MARKET_FILTER_KEYS[name];
      if (!filterKey) return;
      const val = group.stats?.[name] ?? 0;
      if (val > 0) {
        conditions.push({
          key: filterKey,
          min: val,
          label: MARKET_FILTER_UI_LABELS[filterKey] || name
        });
      }
    });

    if (hasPositiveScrolls && conditions.length < 2) {
      conditions.push({ key: 'slots', min: group.scrolls, label: '可升級次數' });
    }
    return conditions;
  }

  function buildQueryClusters(groups) {
    const map = {};
    const clusters = [];
    groups.forEach(group => {
      const conditions = buildGroupConditions(group);
      const condSig = conditions.map(c => `${c.key}=${c.min}`).join('&');
      const key = `${group.name}||scrolls=${group.scrolls}||${condSig}`;
      if (!map[key]) {
        const statHint = conditions
          .filter(c => c.key !== 'slots')
          .map(c => `${c.label}≥${c.min}`)
          .join('・');
        map[key] = {
          key,
          name: group.name,
          displayLabel: statHint ? `${group.name}（${statHint}）` : group.name,
          category: group.category,
          part: group.part,
          scrolls: group.scrolls,
          selected: group.selected.slice(),
          conditions,
          groups: []
        };
        clusters.push(map[key]);
      }
      map[key].groups.push(group);
    });

    // 同品項由高數值往低數值排，先查高浮動裝備
    clusters.sort((a, b) => {
      const ca = CATEGORY_ORDER.indexOf(a.category);
      const cb = CATEGORY_ORDER.indexOf(b.category);
      if (ca !== cb) return ca - cb;
      if (a.name !== b.name) return a.name.localeCompare(b.name, 'zh-Hant');
      const sa = a.conditions.find(c => c.key !== 'slots')?.min ?? -1;
      const sb = b.conditions.find(c => c.key !== 'slots')?.min ?? -1;
      return sb - sa;
    });
    return clusters;
  }

  /* ==========================================================================
   * 7. 遊戲 API 通訊：同步背包、查詢自由市場、讀取攤位
   * ========================================================================== */
  async function postGame(payload, endpoint = '/api/game') {
    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data;
  }

  async function resolveAccountCharacterId() {
    const res = await fetch('/api/account', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) throw new Error(`/api/account HTTP ${res.status}`);
    const account = await res.json();
    const identity = account?.identity || account || {};
    let characterId = identity.activeCharacterId || null;
    try {
      if (sessionStorage.getItem('mapleAccountKey') !== identity.accountKey) {
        sessionStorage.removeItem('mapleCharacter');
        sessionStorage.setItem('mapleAccountKey', identity.accountKey);
      }
      const savedChar = sessionStorage.getItem('mapleCharacter');
      if (savedChar && Array.isArray(identity.characterIds) &&
          identity.characterIds.some(id => String(id) === String(savedChar))) {
        characterId = savedChar;
      }
    } catch (_) { /* ignore */ }
    if (!characterId && Array.isArray(identity.characterIds) && identity.characterIds.length) {
      characterId = identity.characterIds[0];
    }
    return characterId;
  }

  async function fetchGameState() {
    const characterId = await resolveAccountCharacterId();
    if (characterId) state.characterId = characterId;
    const payload = {
      type: 'sync', fullSync: 1, acceptViewDelta: 1,
      viewAlbum: 1, viewTrade: 1, viewGacha: 1, viewLeanEnemies: 1,
      includeSocial: false, includeBossRespawns: false, includeLeisure: false
    };
    if (characterId) payload.characterId = characterId;
    const data = await postGame(payload);
    if (!state.catalogCache) {
      try {
        const cRes = await fetch('/api/catalog?scope=bootstrap', { credentials: 'same-origin', cache: 'no-store' });
        if (cRes.ok) state.catalogCache = await cRes.json();
      } catch (_) { /* ignore */ }
    }
    return { data, catalog: state.catalogCache };
  }

  async function scanBackpackJson(retried = false) {
    addLog('正在同步遊戲 JSON 背包資料…');
    try {
      const gs = await fetchGameState();
      const character = gs.data?.character;
      const bag = character?.equipmentBag;
      const charName = character?.name || null;
      addLog(`角色「${charName || '?'}」，equipmentBag ${Array.isArray(bag) ? `${bag.length} 件` : '無'}。`);
      if (Array.isArray(bag) && bag.length) {
        addLog(`背包裝備樣本（已遮蔽敏感欄位）：${maskSample(bag[0])}`);
      }
      const items = itemsFromGameState(gs) || [];
      const consumables = consumablesFromGameState(gs);
      if (settings.scanType !== 'consumable') {
        if (!items.length) return null;
        const withStats = items.filter(it => Object.keys(it.stats).length > 0).length;
        if (withStats < Math.ceil(items.length / 2)) {
          addLog('JSON 素質欄位比例不足，將改用畫面逐格掃描。');
          return null;
        }
      }
      addLog(`JSON 同步完成：裝備 ${items.length} 件、消耗 ${consumables.length} 種。`);
      return { items, consumables, characterName: charName };
    } catch (err) {
      if (!retried && !state.stop) {
        addLog(`JSON 同步失敗（${err.message}），稍後重試一次…`);
        await humanDelay(3000, 5000);
        return scanBackpackJson(true);
      }
      addLog(`JSON 同步失敗（${err.message}），切換為畫面逐格掃描。`);
      return null;
    }
  }

  async function scanBackpackDom() {
    if (!(await ensurePage('背包'))) throw new Error('無法切換至背包頁面');
    addLog('已進入背包頁面，準備逐格掃描…');
    let equipTab = null;
    document.querySelectorAll('[role="tab"]').forEach(t => {
      if (!inPanel(t) && norm(t.textContent) === '裝備') equipTab = t;
    });
    const catBtn = equipTab || findButton('裝備');
    if (catBtn && (catBtn.getAttribute('aria-selected') === 'false' || catBtn.getAttribute('aria-pressed') === 'false')) {
      clickEl(catBtn);
    }
    await humanDelay(800, 1500);

    for (const inp of document.querySelectorAll('input')) {
      if (inPanel(inp)) continue;
      const ph = inp.getAttribute('placeholder') || '';
      const lab = inp.getAttribute('aria-label') || '';
      if ((ph.includes('搜尋背包') || ph.includes('輸入部分道具名稱') || lab === '搜尋背包' || lab === '搜尋道具') && inp.value) {
        setInputValue(inp, '');
        addLog('已清除背包搜尋條件。');
      }
    }
    await humanDelay(600, 1200);
    await closeDetail();

    const snapshot = backpackCandidates(false);
    if (!snapshot.length) {
      diagnoseBackpack();
      throw new Error('背包找不到裝備格子（已將診斷資訊寫入日誌）');
    }

    const items = [];
    for (let i = 0; i < snapshot.length; i++) {
      if (state.stop) throw new Error('使用者停止');
      let cand = snapshot[i];
      setStatus(`讀取素質 ${i + 1} / ${snapshot.length}：${cand.name}`, i, snapshot.length);
      if (!cand.el.isConnected) {
        const fresh = backpackCandidates(false).find(c => c.name === cand.name);
        if (fresh) cand = fresh;
      }
      await closeDetail();
      try {
        clickEl(cand.el);
        let detail = await waitFor(() => {
          const d = currentDetail();
          return d && d.stats ? d : null;
        }, 2500);
        if (!detail && !state.stop) {
          const open = currentDetail();
          if (open?.closeBtn) {
            const sum = Array.from((open.container || document).querySelectorAll('summary'))
              .find(s => norm(s.textContent).includes('能力明細'));
            if (sum) { try { sum.click(); } catch (_) { /* ignore */ } }
            detail = await waitFor(() => {
              const d = currentDetail();
              return d && d.stats ? d : null;
            }, 1800);
          }
        }
        if (!detail && !state.stop) {
          clickWithPointerSequence(cand.el);
          detail = await waitFor(() => {
            const d = currentDetail();
            return d && d.stats ? d : null;
          }, 1800);
        }
        if (detail?.stats) {
          const txt = detail.container.textContent || '';
          const beforeEquipped = txt.includes('目前穿戴') ? txt.slice(0, txt.indexOf('目前穿戴')) : txt;
          const enh = beforeEquipped.match(/成功強化\s*(\d+)\s*次/);
          const img = cand.el.querySelector?.('img');
          items.push({
            name: cand.name,
            type: '',
            icon: img ? img.getAttribute('src') : null,
            baseStats: null,
            stats: detail.stats,
            scrolls: parseScrolls(beforeEquipped),
            enhanced: enh ? parseInt(enh[1], 10) : null,
            equipped: cand.equipped
          });
          addLog(`(${i + 1}/${snapshot.length}) ${cand.name}：${statsToText(detail.stats)}｜可升級 ${parseScrolls(beforeEquipped) ?? '?'} 次`);
        } else {
          addLog(`(${i + 1}/${snapshot.length}) ${cand.name} 無法讀取素質，已略過。`);
        }
      } catch (err) {
        if (state.stop) throw err;
        addLog(`(${i + 1}/${snapshot.length}) ${cand.name} 讀取異常：${err.message}`);
      }
      await closeDetail();
      await humanDelay(1000, 1900);
    }
    return { items, consumables: [] };
  }

  // v1.1 修正：嚴格依序讀取市場裝備目前素質（totalStats > currentStats > stats > attributes > 頂層欄位），
  // 絕不在已有實例數值時混入 baseStats/cleanStats，並排除所有 req* 穿戴需求欄位。
  function parseGearStats(gear) {
    if (!gear || typeof gear !== 'object') return {};

    // 1. 優先讀取明確代表「目前含強化總素質」的物件
    for (const src of [gear.totalStats, gear.currentStats, gear.stats, gear.attributes]) {
      const extracted = extractStatsFromObject(src);
      if (Object.keys(extracted).length) return extracted;
    }

    // 2. 讀取 gear 頂層素質欄位（過濾掉 0 與 req*）
    const flat = {};
    Object.keys(GEAR_STAT_NAMES).forEach(k => {
      if (typeof gear[k] === 'number' && Number.isFinite(gear[k]) && gear[k] !== 0) {
        flat[GEAR_STAT_NAMES[k]] = gear[k];
      }
    });
    const incFlat = extractStatsFromObject(gear);
    Object.keys(incFlat).forEach(n => {
      if (flat[n] == null && incFlat[n] !== 0) flat[n] = incFlat[n];
    });
    if (Object.keys(flat).length) return flat;

    // 3. 最後才退回 cleanStats / baseStats
    for (const src of [gear.cleanStats, gear.baseStats]) {
      const extracted = extractStatsFromObject(src);
      if (Object.keys(extracted).length) return extracted;
    }
    return {};
  }

  function productToListing(product) {
    const gear = product.gear || {};
    const currency = String(product.priceCurrency || 'mesos');
    if (currency !== 'mesos' && currency !== 'meso') return null;

    const defs = state.catalogCache?.equipment || {};
    const def = defs[gear.key] || defs[product.key] || defs[product.itemKey] || null;
    const scrolls = extractScrolls(gear, product, def);

    return {
      name: product.itemName || product.name || gear.name || '',
      itemKey: product.key || product.itemKey || gear.key || null,
      itemId: product.itemId || gear.itemId || null,
      stats: parseGearStats(gear),
      price: typeof product.price === 'number' ? product.price : parseNumber(product.price),
      seller: product.sellerName || '',
      quantity: typeof product.qty === 'number' ? product.qty : null,
      scrolls
    };
  }

  function marketFiltersPayload(cluster) {
    if (!cluster.conditions.length) return null;
    const stats = cluster.conditions.map(c => ({ key: c.key, min: c.min }));
    if (cluster.category === 'weapon') return { weapon: { type: 'all', stats } };
    if (cluster.category === 'armor') return { armor: { job: 'all', part: 'all', stats } };
    return null;
  }

  async function queryClusterJson(cluster) {
    const listings = [];
    let pagesScanned = 0;

    async function fetchPage(page) {
      if (state.stop) throw new Error('使用者停止');
      const filtersPayload = marketFiltersPayload(cluster);
      const payload = {
        type: 'sync', acceptViewDelta: 1,
        viewAlbum: 1, viewTrade: 1, viewGacha: 1, viewLeanEnemies: 1,
        includeSocial: false, includeBossRespawns: false, includeLeisure: false,
        tradeOnly: false, pokerOnly: false, marketOnly: true, marketLight: false,
        includeMarket: true,
        marketQuery: cluster.name,
        marketPage: state.marketPageBase + page,
        marketStall: null,
        marketCategory: cluster.category === 'consumable' ? 'consume' : 'equip',
        marketMode: 'search',
        marketFilters: filtersPayload
      };
      if (state.characterId) payload.characterId = Number(state.characterId) || state.characterId;

      if (page === 0 && cluster.category !== 'consumable') {
        const condText = cluster.conditions.map(c => `${c.label}≥${c.min}`).join('、') || '無篩選';
        addLog(`市場查詢「${cluster.name}」（${condText}）`);
      }

      try {
        const res = await fetch('/api/game', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`/api/game HTTP ${res.status}${text ? `：${text.slice(0, 160)}` : ''}`);
        }
        const data = await res.json();
        if (data?.market?.mine) state.stall = data.market.mine;
        const products = data?.market?.products;
        if (!Array.isArray(products)) throw new Error('市場回應缺少 products');
        pagesScanned++;

        // 每個分類首次收到市場商品時記錄一筆遮蔽樣本與解析結果，方便核對欄位
        if (products.length && !state.loggedMarketSamples[cluster.category]) {
          state.loggedMarketSamples[cluster.category] = true;
          const parsedFirst = productToListing(products[0]);
          addLog(`[市場樣本-${cluster.category}] 原始：${maskSample(products[0])}`);
          if (parsedFirst) {
            addLog(`[市場解析] ${parsedFirst.name}｜${statsToText(parsedFirst.stats)}｜可升級 ${parsedFirst.scrolls ?? '未知'} 次｜${formatNumber(parsedFirst.price)}`);
          }
        }

        products.forEach(p => {
          const l = productToListing(p);
          if (l && (l.name || l.itemKey || l.itemId != null) && l.price != null) listings.push(l);
        });
        if (state.compareProgress) {
          state.compareProgress.current = cluster.displayLabel || cluster.name;
          renderResults();
        }
        if (products.length >= 20 && pagesScanned < settings.maxPages) {
          await paceDelay(2500, 5000);
          await fetchPage(page + 1);
        }
      } catch (err) {
        if (page === 0 && state.marketPageBase === 0 && !state.stop && /HTTP 400/.test(err.message || '')) {
          state.marketPageBase = 1;
          addLog('市場頁碼 0 回傳 HTTP 400，改用起始頁碼 1 重試…');
          await humanDelay(1200, 2200);
          return fetchPage(0);
        }
        throw err;
      }
    }

    await fetchPage(0);
    return { listings, pagesScanned, viaJson: true };
  }

  function parseDomListing(article) {
    const text = article.textContent || '';
    let name = '';
    const summary = article.querySelector('summary');
    if (summary) {
      name = norm(summary.textContent)
        .replace(/^▶\s*/, '')
        .replace(/\s*[·・]\s*查看內容\s*$/, '')
        .replace(/\s*\+\d+\s*$/, '');
    }
    if (!name) {
      const img = article.querySelector('img');
      if (img) name = norm(img.getAttribute('alt') || '');
    }
    const stats = parseStatsTable(article) || parseStatsSummary(text) || {};
    const priceMatch = compact(text).match(/([\d,]+)楓幣[/／]件/);
    const sellerMatch = text.match(/賣家：\s*([^·・\n]+)/);
    const qtyMatch = text.match(/數量\s*(\d+)/);
    return {
      name,
      stats,
      price: priceMatch ? parseNumber(priceMatch[1]) : null,
      seller: sellerMatch ? norm(sellerMatch[1]) : '',
      quantity: qtyMatch ? parseInt(qtyMatch[1], 10) : null,
      scrolls: parseScrolls(text)
    };
  }

  function currentDomListings() {
    const list = [];
    document.querySelectorAll('article, [role="article"]').forEach(art => {
      if (inPanel(art)) return;
      const l = parseDomListing(art);
      if (l.name && l.price != null) list.push(l);
    });
    return list;
  }

  function currentPageNumber() {
    const m = (document.body.textContent || '').match(/第\s*(\d+)\s*頁/);
    return m ? parseInt(m[1], 10) : null;
  }

  // v1.1 新增：DOM 備援查詢時同步設定「武器／防具」篩選彈窗的兩個條件，避免抓到未篩選的低素質清單
  async function applyMarketUiFilterModal(cluster) {
    if (cluster.category !== 'weapon' && cluster.category !== 'armor') return;
    const triggerLabel = cluster.category === 'weapon' ? '武器' : '防具';
    const triggerBtn = findButton(triggerLabel);
    if (!triggerBtn) return;

    clickEl(triggerBtn);
    const modal = await waitFor(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], dialog, div'))
        .filter(d => !inPanel(d) && isVisible(d) && (d.textContent || '').includes(`${triggerLabel}篩選`));
      return dialogs[dialogs.length - 1] || null;
    }, 3000);
    if (!modal) return;

    await humanDelay(300, 600);
    const clearBtn = findButton('清空過濾條件', modal);
    if (clearBtn) {
      clickEl(clearBtn);
      await humanDelay(250, 450);
    }

    const conds = cluster.conditions || [];
    if (conds.length) {
      // 尋找包含「不限」「可升級次數」選項的條件下拉選單
      const selects = Array.from(modal.querySelectorAll('select')).filter(sel =>
        Array.from(sel.options || []).some(o => norm(o.textContent) === '可升級次數')
      );
      const numInputs = Array.from(modal.querySelectorAll('input[type="number"], input:not([type="hidden"])'))
        .filter(inp => isVisible(inp));

      for (let i = 0; i < Math.min(conds.length, selects.length, numInputs.length); i++) {
        const c = conds[i];
        const uiLabel = MARKET_FILTER_UI_LABELS[c.key] || c.label;
        if (setSelectByText(selects[i], uiLabel)) {
          setInputValue(numInputs[i], c.min);
        }
      }
      await humanDelay(300, 600);
    }

    const confirmBtn = findButton('確認', modal);
    if (confirmBtn) {
      clickEl(confirmBtn);
      await humanDelay(600, 1100);
    }
  }

  async function queryClusterUi(cluster) {
    const listings = [];
    let pagesScanned = 0;

    if (!(await ensurePage('自由市場'))) throw new Error('無法進入自由市場');
    await humanDelay(900, 1600);

    if (!marketSearchInput()) {
      const browseBtn = findButton('逛攤位');
      if (browseBtn && browseBtn.getAttribute('aria-pressed') !== 'true') clickEl(browseBtn);
      let found = await waitFor(marketSearchInput, 3000);
      if (!found) {
        const openBtn = findButton('搜尋商品') || findButtonStartsWith('搜尋商品') || findButton('搜尋');
        if (openBtn) clickEl(openBtn);
        found = await waitFor(marketSearchInput, 5000);
      }
      if (!found) throw new Error('找不到自由市場搜尋框');
    }

    const currBtn = findButtonStartsWith('標價：') || findButtonIncludes('標價：');
    if (currBtn && buttonName(currBtn).includes('商城點數')) {
      clickEl(currBtn);
      await waitFor(() => {
        const b = findButtonIncludes('標價：');
        return b && !buttonName(b).includes('商城點數') ? b : null;
      }, 5000);
      await humanDelay(900, 1700);
    }

    const sortBtn = findButton('價格 低→高') || findButton('價格 高→低') ||
      findButtonIncludes('低→高') || findButtonIncludes('高→低');
    if (sortBtn && !buttonName(sortBtn).includes('低→高')) {
      clickEl(sortBtn);
      await waitFor(() => findButtonIncludes('低→高'), 5000);
      await humanDelay(900, 1700);
    }

    await applyMarketUiFilterModal(cluster);

    const input = marketSearchInput();
    if (!input) throw new Error('找不到自由市場搜尋框');
    await typeInputHuman(input, cluster.name);

    const searchBtn = findButton('搜尋');
    if (!searchBtn) throw new Error('找不到市場「搜尋」按鈕');
    clickEl(searchBtn);
    await humanDelay(1200, 2200);

    await waitFor(() => {
      if (currentDomListings().length) return true;
      if (/查無|沒有.*商品|無符合|找不到/.test(document.body.textContent || '')) return true;
      return null;
    }, 8000);

    while (!state.stop) {
      pagesScanned++;
      currentDomListings().forEach(l => {
        if (norm(l.name) === norm(cluster.name)) listings.push(l);
      });
      if (pagesScanned >= settings.maxPages) break;
      const nextBtn = findButton('下一頁');
      if (!nextBtn || nextBtn.disabled || nextBtn.getAttribute('aria-disabled') === 'true') break;
      const beforePage = currentPageNumber();
      const beforeSig = currentDomListings().map(l => `${l.name}${l.price}${l.seller || ''}`).join('|');
      clickEl(nextBtn);
      const changed = await waitFor(() => {
        const p = currentPageNumber();
        if (beforePage != null && p != null && p !== beforePage) return true;
        const sig = currentDomListings().map(l => `${l.name}${l.price}${l.seller || ''}`).join('|');
        return sig && sig !== beforeSig ? true : null;
      }, 6000);
      if (!changed) break;
      await paceDelay(2500, 5000);
    }

    return { listings, pagesScanned, viaJson: false };
  }

  async function queryCluster(cluster) {
    try {
      return await queryClusterJson(cluster);
    } catch (err) {
      if (state.stop) throw err;
      addLog(`市場 JSON 查詢失敗（${err.message}），切換至畫面搜尋。`);
      return queryClusterUi(cluster);
    }
  }

  function extractNextTwoPrices(candidates, chosen) {
    if (!chosen || !Array.isArray(candidates) || candidates.length < 2) {
      return { secondPrice: null, thirdPrice: null };
    }
    let skippedSelf = false;
    const higher = [];
    for (const l of candidates) {
      if (!skippedSelf && l === chosen) {
        skippedSelf = true;
        continue;
      }
      if (l.price != null && l.price >= chosen.price) {
        higher.push(l.price);
      }
    }
    higher.sort((a, b) => a - b);
    return {
      secondPrice: higher.length >= 1 ? higher[0] : null,
      thirdPrice: higher.length >= 2 ? higher[1] : null
    };
  }

  function assignListings(groups, listings) {
    groups.forEach(group => {
      let exact = null;
      let near = null;
      let nearDiff = null;
      const qualifiedPool = [];
      listings.forEach(listing => {
        if (norm(listing.name) !== norm(group.name)) return;
        // 嚴格比對剩餘可升級次數（武器/防具各自不同，須完全相等）
        if (group.scrolls != null && listing.scrolls !== group.scrolls) return;
        const diffs = [];
        let allEqual = true;
        let allNotLower = true;
        group.selected.forEach(name => {
          const mine = group.stats[name] ?? 0;
          const market = listing.stats[name] ?? 0;
          diffs.push(market - mine);
          if (market !== mine) allEqual = false;
          if (market < mine) allNotLower = false;
        });
        if (allEqual || allNotLower) qualifiedPool.push(listing);
        if (allEqual) {
          if (!exact || listing.price < exact.price) exact = listing;
        } else if (allNotLower) {
          let better = !near;
          if (near) {
            for (let i = 0; i < diffs.length; i++) {
              if (diffs[i] !== nearDiff[i]) { better = diffs[i] < nearDiff[i]; break; }
              if (i === diffs.length - 1) better = listing.price < near.price;
            }
          }
          if (better) { near = listing; nearDiff = diffs; }
        }
      });
      if (exact) {
        group.listing = exact;
        group.matchType = group.selected.length ? 'exact' : 'nameonly';
        group.diffs = group.selected.map(() => 0);
        const nxt = extractNextTwoPrices(qualifiedPool, exact);
        group.matchedSecondPrice = nxt.secondPrice;
        group.matchedThirdPrice = nxt.thirdPrice;
      } else if (near) {
        group.listing = near;
        group.matchType = 'near';
        group.diffs = nearDiff;
        const nxt = extractNextTwoPrices(qualifiedPool, near);
        group.matchedSecondPrice = nxt.secondPrice;
        group.matchedThirdPrice = nxt.thirdPrice;
      } else {
        group.listing = null;
        group.matchType = 'none';
        group.diffs = null;
        group.matchedSecondPrice = null;
        group.matchedThirdPrice = null;
      }
    });
  }

  function assignLowered(groups, listings, step) {
    groups.forEach(group => {
      if (group.matchType !== 'none' || !group.selected.length) return;
      let best = null;
      let bestDiffs = null;
      const loweredPool = [];
      listings.forEach(listing => {
        if (norm(listing.name) !== norm(group.name)) return;
        if (group.scrolls != null && listing.scrolls !== group.scrolls) return;
        const diffs = [];
        let ok = true;
        group.selected.forEach((name, i) => {
          const mine = group.stats[name] ?? 0;
          const market = listing.stats[name] ?? 0;
          diffs.push(market - mine);
          if (i === 0 ? market < mine - step : market < mine) ok = false;
        });
        if (!ok || diffs[0] >= 0) return;
        loweredPool.push(listing);
        let better = !best;
        if (best) {
          for (let i = 0; i < diffs.length; i++) {
            if (diffs[i] !== bestDiffs[i]) { better = diffs[i] > bestDiffs[i]; break; }
            if (i === diffs.length - 1) better = listing.price < best.price;
          }
        }
        if (better) { best = listing; bestDiffs = diffs; }
      });
      if (best) {
        group.listing = best;
        group.matchType = 'lowered';
        group.diffs = bestDiffs;
        group.loweredBy = -bestDiffs[0];
        const nxt = extractNextTwoPrices(loweredPool, best);
        group.matchedSecondPrice = nxt.secondPrice;
        group.matchedThirdPrice = nxt.thirdPrice;
      }
    });
  }

  function pickConsumableListingSmart(listings, cluster) {
    const matched = listings.filter(l =>
      norm(l.name) === norm(cluster.name) ||
      (cluster.itemKey && l.itemKey && String(l.itemKey) === String(cluster.itemKey)) ||
      (cluster.itemId != null && l.itemId != null && String(l.itemId) === String(cluster.itemId))
    );
    if (!matched.length) {
      return { chosen: null, secondPrice: null, thirdPrice: null, skippedSmallLots: [] };
    }
    const sorted = matched.slice().sort((a, b) => a.price - b.price);
    let chosenIdx = 0;
    const skippedSmallLots = [];

    if (settings.skipSmallConsumableLots && sorted.length >= 2) {
      for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i];
        const curQty = Math.max(1, Number(cur.quantity) || 1);
        const ahead = sorted.slice(i + 1).filter(x => x.price > cur.price).slice(0, 5);
        const refBulkQty = ahead.reduce((mx, x) => Math.max(mx, Math.max(1, Number(x.quantity) || 1)), 0);
        const smallCap = Math.min(30, Math.max(2, Math.floor(refBulkQty * 0.05)));
        if (refBulkQty >= 20 && curQty <= smallCap && refBulkQty >= curQty * 10) {
          skippedSmallLots.push({ price: cur.price, qty: curQty });
          continue;
        }
        chosenIdx = i;
        break;
      }
    }

    const chosen = sorted[chosenIdx] || sorted[0];
    const rest = sorted.slice(chosenIdx + 1).filter(x => x.price >= chosen.price);
    return {
      chosen,
      secondPrice: rest.length >= 1 ? rest[0].price : null,
      thirdPrice: rest.length >= 2 ? rest[1].price : null,
      skippedSmallLots
    };
  }

  /* ==========================================================================
   * 8. 上架與我的攤位 & CSV 匯出
   * ========================================================================== */
  function listRowKey(row) {
    return `${row.category}||${row.name}||${JSON.stringify(row.stats || {})}||${row.scrolls}`;
  }

  function listMaxQty(row) {
    return row.category === 'consumable' ? Math.min(row.count, row.maxQty || 999) : row.count;
  }

  function defaultListPrice(row) {
    const base = row?.listing?.price;
    if (!base || base <= 0) return 0;
    return settings.autoUndercutOne ? Math.max(1, base - 1) : base;
  }

  function listSelOf(row) {
    const key = listRowKey(row);
    const defPrice = defaultListPrice(row);
    if (!state.listSel[key]) {
      state.listSel[key] = {
        on: false,
        qty: listMaxQty(row),
        price: defPrice,
        pct: 0,
        custom: false
      };
    }
    const sel = state.listSel[key];
    if (sel.qty > listMaxQty(row)) sel.qty = listMaxQty(row);
    if (!sel.on) {
      sel.qty = listMaxQty(row);
      sel.price = defPrice;
      sel.pct = 0;
      sel.custom = false;
    }
    return sel;
  }

  function syncAutoUndercutPrices() {
    (state.results || []).forEach(row => {
      const key = listRowKey(row);
      const sel = state.listSel[key];
      if (sel && !sel.custom && (sel.pct || 0) === 0) {
        sel.price = defaultListPrice(row);
      }
    });
  }

  function selectedListRows() {
    return state.results.filter(r => state.listSel[listRowKey(r)]?.on);
  }

  function getStallSlotStats() {
    const mine = state.stall;
    if (!mine) return { known: false, used: 0, max: 50, free: 50 };
    const used = Number(mine.count ?? (Array.isArray(mine.listings) ? mine.listings.length : 0)) || 0;
    const max = Number(mine.maxSlots || mine.capacity || 50) || 50;
    return { known: true, used, max, free: Math.max(0, max - used) };
  }

  function rowSlotsCost(row, qtyOverride = null) {
    if (!row) return 0;
    if (row.category === 'consumable') return 1;
    const q = qtyOverride != null ? qtyOverride : listSelOf(row).qty;
    return Math.max(1, Number(q) || 1);
  }

  function selectedListSlots() {
    return selectedListRows().reduce((sum, r) => sum + rowSlotsCost(r), 0);
  }

  function resultsToCsv() {
    const rows = [[
      '分類', '品名', '背包數量', '比對屬性', '我的素質', '可升級次數',
      '浮動（第一屬性）', '浮動明細', '比對結果', '市場最低價',
      '次低價', '第三低價', '建議上架價', '稅後實拿(95%)', 'NPC出售價',
      '市場素質', '市場可升級次數', '賣家', '備註', '掃描頁數'
    ]];
    sortResults(state.results).forEach(row => {
      const sugPrice = defaultListPrice(row);
      const netPrice = sugPrice > 0 ? Math.floor(sugPrice * 0.95) : '';
      const secondP = row.marketSecondPrice != null ? row.marketSecondPrice : '';
      const thirdP = row.marketThirdPrice != null ? row.marketThirdPrice : '';
      if (row.category === 'consumable') {
        const skipList = Array.isArray(row.skippedSmallLots) ? row.skippedSmallLots : [];
        const note = skipList.length
          ? `略過${skipList.length}筆小量(${skipList.slice(0, 2).map(s => `${s.price}×${s.qty}`).join('/')})`
          : '';
        rows.push([
          '消耗', row.name, row.count, '', '', '', '', '',
          row.listing ? (skipList.length ? '大量主流價' : '最低單價') : '無符合',
          row.listing ? row.listing.price : '',
          secondP,
          thirdP,
          sugPrice || '',
          netPrice,
          '',
          row.listing ? `估值 ${row.listing.price * row.count}` : '',
          '',
          row.listing ? row.listing.seller : '',
          note,
          row.pagesScanned
        ]);
        return;
      }
      const mineStats = row.selected.length
        ? row.selected.map(n => `${n} ${row.stats[n] ?? 0}`).join('・') : '未選屬性';
      const marketStats = row.listing
        ? row.selected.map(n => `${n} ${row.listing.stats[n] ?? 0}`).join('・') : '';
      const matchLabel = row.matchType === 'exact' ? '同素質'
        : row.matchType === 'near' ? '最接近高於'
        : row.matchType === 'lowered' ? `降階 -${row.loweredBy || ''}`
        : row.matchType === 'nameonly' ? '未過濾' : '無符合';
      const equipNote = (row.listing && row.marketSecondPrice && row.listing.price < row.marketSecondPrice * 0.8)
        ? '首低疑急售' : '';
      rows.push([
        `${CATEGORY_LABELS[row.category] || '其他'}・${row.part}`,
        row.name,
        row.count,
        row.selected.join('、'),
        mineStats,
        row.scrolls == null ? '' : row.scrolls,
        row.floatTotal == null ? '' : row.floatTotal,
        row.floatDiffs ? row.selected.map((n, i) => `${n} ${floatValueText(row.floatDiffs[i])}`).join('・') : '',
        matchLabel,
        row.listing ? row.listing.price : '',
        secondP,
        thirdP,
        sugPrice || '',
        netPrice,
        row.sellPrice != null ? row.sellPrice : '',
        marketStats,
        row.listing && row.listing.scrolls != null ? row.listing.scrolls : '',
        row.listing ? row.listing.seller : '',
        equipNote,
        row.pagesScanned
      ]);
    });
    return rows.map(r => r.map(cell => `"${String(cell == null ? '' : cell).replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  function copyCsv() {
    if (!state.results.length) { addLog('目前沒有比價結果可複製。'); return; }
    const csv = resultsToCsv();
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(csv).then(() => {
        setStatus('CSV 已複製到剪貼簿');
        addLog('已複製比價結果 CSV。');
      }, () => addLog('剪貼簿複製失敗，請改用下載 CSV。'));
    } else {
      addLog('此瀏覽器不支援剪貼簿，請改用下載 CSV。');
    }
  }

  function downloadCsv() {
    if (!state.results.length) { addLog('目前沒有比價結果可下載。'); return; }
    const blob = new Blob(['\ufeff' + resultsToCsv()], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `szg08-market-v${VERSION}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatus('CSV 檔案已下載');
    addLog('已匯出並下載 CSV 檔案。');
  }

  function confirmAndList() {
    const rows = selectedListRows();
    if (!rows.length) return;
    const invalid = rows.find(r => !(listSelOf(r).price > 0));
    if (invalid) {
      window.alert(`「${invalid.name}」單價尚未設定（需大於 0），請先輸入價格再上架。`);
      return;
    }
    let totalNet = 0;
    const lines = rows.map(r => {
      const sel = listSelOf(r);
      const netEach = Math.floor(sel.price * 0.95);
      totalNet += netEach * sel.qty;
      const undercutHint = settings.autoUndercutOne && !sel.custom && (sel.pct || 0) === 0 && r.listing ? '（已自動 -1）' : '';
      return `• ${r.name} ×${sel.qty}  ｜單價 ${formatNumber(sel.price)} 楓幣${undercutHint}`;
    });
    const totalSlots = rows.reduce((sum, r) => sum + rowSlotsCost(r), 0);
    const stallInfo = getStallSlotStats();
    if (stallInfo.known && totalSlots > stallInfo.free) {
      window.alert(
        `攤位剩餘格數不足，無法上架！\n\n` +
        `• 目前攤位：${stallInfo.used} / ${stallInfo.max} 格（剩餘 ${stallInfo.free} 格）\n` +
        `• 本次勾選：共佔 ${totalSlots} 格（超出 ${totalSlots - stallInfo.free} 格）\n\n` +
        `請先減少勾選項目或調低裝備上架數量後再試。`
      );
      return;
    }
    const slotHint = stallInfo.known
      ? `共佔攤位 ${totalSlots} 格／剩餘 ${stallInfo.free} 格`
      : `共佔攤位 ${totalSlots} 格`;
    const ok = window.confirm(
      `確認上架以下物品？（${slotHint}，成交扣 5% 手續費，預估稅後總實拿 ${formatNumber(totalNet)} 楓幣）\n\n${lines.join('\n')}`
    );
    if (ok) doList(rows);
  }

  async function doList(rows) {
    const items = [];
    rows.forEach(row => {
      const sel = listSelOf(row);
      if (row.category === 'consumable') {
        if (row.itemKey) items.push({ value: `item:${row.itemKey}`, qty: sel.qty, price: sel.price, name: row.name });
      } else {
        (row.uids || []).slice(0, sel.qty).forEach(uid => {
          items.push({ value: `gear:${uid}`, qty: 1, price: sel.price, name: row.name });
        });
      }
    });

    if (!items.length) {
      setStatus('缺少物品 UID／Key，請先重新掃描背包');
      return;
    }

    state.running = true;
    state.stop = false;
    updateFooterUI();
    addLog(`準備透過遊戲介面批量上架 ${items.length} 項物品…`);

    try {
      await paceDelay(800, 1500);
      if (!document.getElementById('marketAdd')) {
        clickText('自由市場');
        await paceDelay(1200, 2200);
        clickText('我的攤位');
        await paceDelay(1200, 2200);
        if (!document.getElementById('marketAdd') && clickText('開始擺攤')) {
          addLog('尚未開攤，自動點選儲存攤位…');
          await paceDelay(1000, 1800);
          clickText('儲存攤位');
          await paceDelay(1500, 2500);
        }
        await waitFor(() => document.getElementById('marketAdd'), 8000, true);
      }

      document.getElementById('marketAdd').click();
      await waitFor(() => document.getElementById('marketBatchAdd'), 8000, true);

      for (let idx = 0; idx < items.length; idx++) {
        if (state.stop) throw new Error('使用者停止');
        const item = items[idx];
        setStatus(`填入上架資料 ${idx + 1} / ${items.length}：${item.name}`, idx, items.length);
        await paceDelay(900, 1700);
        document.getElementById('marketBatchAdd')?.click();
        await paceDelay(500, 900);

        const cat = item.value.startsWith('item:') ? '消耗' : '裝備';
        document.querySelectorAll('[data-market-category]').forEach(b => {
          if (norm(b.textContent) === cat) b.click();
        });
        await paceDelay(500, 900);

        const search = document.getElementById('marketProductSearch');
        if (search) setInputValue(search, item.name);

        const option = await waitFor(() => document.querySelector(`[data-batch-option="${item.value}"]`), 8000, true);
        option.click();
        await paceDelay(600, 1200);

        const priceInput = document.querySelector(`[data-batch-price="${idx}"]`);
        if (priceInput) setInputValue(priceInput, item.price);
        const qtyInput = document.querySelector(`[data-batch-qty="${idx}"]`);
        if (qtyInput) setInputValue(qtyInput, item.qty);

        addLog(`已填入：${item.name} ×${item.qty}，單價 ${formatNumber(item.price)}`);
      }

      await paceDelay(1200, 2200);
      const confirmBtn = document.getElementById('marketListConfirm');
      if (!confirmBtn) throw new Error('找不到確認上架按鈕 (#marketListConfirm)');
      confirmBtn.click();
      await paceDelay(2000, 3500);

      const errEl = document.getElementById('marketError');
      if (errEl && norm(errEl.textContent)) throw new Error(norm(errEl.textContent));

      addLog('批量上架完成。');
      setStatus('批量上架完成', 1, 1);
      rows.forEach(r => { listSelOf(r).on = false; });
      renderResults();
      showPage('stall');
      await refreshStall();
    } catch (err) {
      addLog(`上架失敗：${err.message}`);
      setStatus(`上架失敗：${err.message}`);
    } finally {
      state.running = false;
      updateFooterUI();
    }
  }

  async function refreshStall(silent = false) {
    if (state.stallLoading) return state.stall;
    state.stallLoading = true;
    if (!silent) setStatus('正在讀取我的攤位…');
    try {
      if (!state.characterId) {
        const cid = await resolveAccountCharacterId().catch(() => null);
        if (cid) state.characterId = cid;
      }
      const data = await postGame({
        type: 'sync',
        characterId: state.characterId,
        includeMarket: true,
        marketMode: 'browse',
        marketQuery: '',
        marketPage: 0,
        marketCategory: 'all',
        marketFilters: null
      });
      state.stall = data?.market?.mine || null;
      renderStall();
      if (state.page === 'result') renderResults();
      updateFooterUI();
      if (!silent) setStatus(state.stall ? '攤位資料已更新' : '目前尚無攤位');
      return state.stall;
    } catch (err) {
      if (!silent) setStatus(`攤位讀取失敗：${err.message}`);
      addLog(`攤位讀取失敗：${err.message}`);
      return null;
    } finally {
      state.stallLoading = false;
      if (state.page === 'result') renderResults();
    }
  }

  /* ==========================================================================
   * 9. 主流程控制（掃描、比價、工作階段存取、診斷）
   * ========================================================================== */
  function saveSession() {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        pending: state.pending,
        results: state.results,
        characterId: state.characterId,
        characterName: state.characterName,
        savedAt: Date.now()
      }));
    } catch (_) { /* ignore */ }
  }

  async function restoreSession() {
    let raw;
    try { raw = localStorage.getItem(SESSION_KEY); } catch (_) { return; }
    if (!raw) return;
    let session;
    try { session = JSON.parse(raw); } catch (_) { return; }
    if (!session.characterId) {
      try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }
      return;
    }
    try {
      const currentId = await resolveAccountCharacterId();
      if (!currentId || String(currentId) !== String(session.characterId)) {
        try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }
        state.scanSummaryText = '偵測到切換角色／帳號，已自動清除舊紀錄，請重新掃描。';
        addLog(state.scanSummaryText);
        renderAll();
        return;
      }
      state.characterId = currentId;
      state.characterName = session.characterName || null;
      if (session.pending?.kinds) state.pending = session.pending;
      if (Array.isArray(session.results)) state.results = session.results;
      if (state.pending) {
        const timeStr = new Date(session.savedAt).toLocaleString('zh-TW');
        state.scanSummaryText = `已還原紀錄（${timeStr}）：裝備 ${state.pending.items.length} 件、消耗 ${state.pending.consumables?.length || 0} 種。`;
        addLog(state.scanSummaryText);
      }
      renderAll();
    } catch (_) {
      addLog('暫時無法核對角色資訊，略過還原舊紀錄；可直接重新掃描。');
    }
  }

  async function runScan() {
    state.running = true;
    state.stop = false;
    state.pending = null;
    state.results = [];
    state.listSel = {};
    state.stall = null;
    state.loggedMarketSamples = {};
    state.scanCount++;
    try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }

    state.flowStep = 'scan';
    showPage('scan');
    setStatus('正在同步背包資料…', 0, 1);
    updateFooterUI();

    const typeLabel = settings.scanType === 'equipment' ? '僅裝備'
      : settings.scanType === 'consumable' ? '僅消耗' : '裝備＋消耗';
    addLog(`開始第 ${state.scanCount} 次背包掃描（${typeLabel}）…`);

    try {
      await humanDelay(600, 1400);
      let result = await scanBackpackJson();
      if (!result) {
        if (settings.scanType === 'consumable') {
          throw new Error('JSON 讀不到消耗品，畫面備援僅支援裝備掃描');
        }
        result = await scanBackpackDom();
      }

      const items = (result.items || []).filter(it => !it.equipped);
      const consumables = result.consumables || [];
      const kinds = buildKinds(items);
      if (result.characterName) state.characterName = result.characterName;

      state.pending = { items, kinds, consumables, characterName: state.characterName };
      settings.expandedKinds = [];
      autoSelectFloatKinds();
      saveSession();

      const wCount = kinds.filter(k => k.category === 'weapon').reduce((s, k) => s + k.count, 0);
      const aCount = kinds.filter(k => k.category === 'armor').reduce((s, k) => s + k.count, 0);
      const cQty = consumables.reduce((s, it) => s + it.qty, 0);
      const timeNow = new Date().toLocaleTimeString('zh-TW', { hour12: false });

      state.scanSummaryText = `上次掃描 ${timeNow}（${typeLabel}）：裝備 ${items.length} 件（武 ${wCount}／防 ${aCount}）、消耗 ${consumables.length} 種（共 ${formatNumber(cQty)} 個）`;
      addLog(`掃描完成：裝備 ${items.length} 件（${kinds.length} 種）、消耗 ${consumables.length} 種。`);
      setStatus('掃描完成，請挑選要比價的品項', 1, 4);

      if (settings.scanType === 'consumable') {
        state.flowStep = 'consumable';
        showPage('consumable');
      } else {
        state.flowStep = 'equipment';
        showPage('equipment');
      }
      renderAll();
    } catch (err) {
      state.pending = null;
      state.flowStep = 'scan';
      state.scanSummaryText = `掃描未完成：${err.message}`;
      addLog(`掃描中止：${err.message}`);
      setStatus('已停止');
      showPage('scan');
      renderAll();
    } finally {
      state.running = false;
      updateFooterUI();
    }
  }

  function computeMarketStats(cluster, listings) {
    const sameListings = listings.filter(l => norm(l.name) === norm(cluster.name));
    const samePrices = sameListings.map(l => l.price).sort((a, b) => a - b);
    const sellers = {};
    sameListings.forEach(l => { if (l.seller) sellers[l.seller] = (sellers[l.seller] || 0) + 1; });
    const sellerNames = Object.keys(sellers);
    return {
      marketCount: samePrices.length,
      marketMedian: samePrices.length ? samePrices[Math.floor(samePrices.length / 2)] : null,
      marketSellers: sellerNames.length,
      marketTopShare: sameListings.length && sellerNames.length
        ? Math.max(...sellerNames.map(n => sellers[n])) / sameListings.length : null
    };
  }

  async function runCompare() {
    const pending = state.pending;
    if (!pending) return;

    const groups = settings.scanType === 'consumable' ? [] : buildCompareGroups(pending.kinds);
    const clusters = buildQueryClusters(groups);
    const consumableItems = settings.scanType === 'equipment' ? [] : selectedConsumables();

    consumableItems.forEach(item => {
      const group = {
        name: item.name, icon: item.icon || null,
        category: 'consumable', part: '', count: item.qty,
        selected: [], stats: {}, scrolls: null,
        floatTotal: null, floatDiffs: null, consumable: true,
        itemKey: item.itemKey || null, maxQty: item.maxQty || 999
      };
      groups.push(group);
      clusters.push({
        key: `consumable||${item.name}`,
        name: item.name, itemKey: item.itemKey || null, itemId: item.itemId || null,
        category: 'consumable', part: '', scrolls: null,
        selected: [], conditions: [], groups: [group]
      });
    });

    if (!groups.length) {
      setStatus('沒有已選取或符合浮動條件的項目');
      addLog('沒有可查價項目，請調整裝備／消耗選取狀態。');
      return;
    }

    state.running = true;
    state.stop = false;
    state.results = [];
    state.listSel = {};
    state.flowStep = 'result';
    state.compareProgress = { done: 0, total: clusters.length, current: '' };
    showPage('result');
    updateFooterUI();

    const splitMsg = groups.length === clusters.length
      ? `共 ${clusters.length} 組獨立數值查詢`
      : `共 ${groups.length} 組目標，拆分為 ${clusters.length} 次市場查詢`;
    addLog(`開始比價：${splitMsg}（上限 ${settings.maxPages} 頁、降階 ${settings.lowerSteps}）。`);

    try {
      const nameOnlyCache = {};
      if (settings.querySpeed !== 'smooth' && settings.querySpeed !== 'none') {
        await paceDelay(1600, 3200);
      }
      for (let i = 0; i < clusters.length; i++) {
        if (state.stop) throw new Error('使用者停止');
        const cluster = clusters[i];
        const clusterLabel = cluster.displayLabel || cluster.name;
        state.compareProgress.current = clusterLabel;
        setStatus(`查詢 ${i + 1} / ${clusters.length}：${clusterLabel}`, i, clusters.length);
        renderResults();

        const res = await queryCluster(cluster);
        let statsMeta = computeMarketStats(cluster, res.listings);

        if (cluster.category === 'consumable') {
          const picked = pickConsumableListingSmart(res.listings, cluster);
          cluster.groups[0].listing = picked.chosen;
          cluster.groups[0].matchType = picked.chosen ? 'exact' : 'none';
          cluster.groups[0].diffs = null;
          cluster.groups[0].matchedSecondPrice = picked.secondPrice;
          cluster.groups[0].matchedThirdPrice = picked.thirdPrice;
          cluster.groups[0].skippedSmallLots = picked.skippedSmallLots;
        } else {
          assignListings(cluster.groups, res.listings);
          let lowerStep = 0;
          while (!state.stop) {
            const unmatched = cluster.groups.filter(g => g.matchType === 'none' && g.selected.length);
            if (!unmatched.length) break;
            if (lowerStep >= settings.lowerSteps) {
              const cacheKey = `${cluster.category}||${norm(cluster.name)}`;
              let nameRes = nameOnlyCache[cacheKey];
              if (!nameRes) {
                addLog(`「${clusterLabel}」降階 ${settings.lowerSteps} 後無果，改用品名查詢。`);
                await paceDelay(4500, 9000);
                if (state.stop) throw new Error('使用者停止');
                nameRes = await queryCluster({
                  key: cluster.key, name: cluster.name, displayLabel: clusterLabel, category: cluster.category,
                  part: cluster.part, scrolls: null, selected: [], conditions: [], groups: cluster.groups
                });
                nameOnlyCache[cacheKey] = nameRes;
              } else {
                addLog(`「${clusterLabel}」降階無果，沿用已快取的同品名市場清單。`);
              }
              if (statsMeta.marketCount === 0 && nameRes.listings.length) {
                statsMeta = computeMarketStats(cluster, nameRes.listings);
              }
              cluster.groups.forEach(g => {
                if (g.matchType !== 'none') return;
                const sameSlotPool = [];
                const anyPool = [];
                let bestSameSlot = null;
                let bestAny = null;
                nameRes.listings.forEach(l => {
                  if (norm(l.name) !== norm(g.name)) return;
                  anyPool.push(l);
                  if (g.scrolls != null && l.scrolls === g.scrolls) {
                    sameSlotPool.push(l);
                    if (!bestSameSlot || l.price < bestSameSlot.price) bestSameSlot = l;
                  }
                  if (!bestAny || l.price < bestAny.price) bestAny = l;
                });
                const chosen = bestSameSlot || bestAny;
                if (chosen) {
                  g.listing = chosen;
                  g.matchType = 'nameonly';
                  g.diffs = g.selected.map(n => (chosen.stats[n] ?? 0) - (g.stats[n] ?? 0));
                  const poolUsed = bestSameSlot ? sameSlotPool : anyPool;
                  const nxt = extractNextTwoPrices(poolUsed, chosen);
                  g.matchedSecondPrice = nxt.secondPrice;
                  g.matchedThirdPrice = nxt.thirdPrice;
                }
              });
              break;
            }
            lowerStep++;
            addLog(`「${clusterLabel}」無精準結果，降階 -${lowerStep} 重查…`);
            await paceDelay(4500, 9000);
            if (state.stop) throw new Error('使用者停止');
            const primaryStatKey = cluster.conditions.find(c => c.key !== 'slots')?.key;
            const loweredRes = await queryCluster({
              ...cluster,
              conditions: cluster.conditions.map(c =>
                c.key === primaryStatKey ? { ...c, min: Math.max(0, c.min - lowerStep) } : c
              )
            });
            if (statsMeta.marketCount === 0 && loweredRes.listings.length) {
              statsMeta = computeMarketStats(cluster, loweredRes.listings);
            }
            assignLowered(cluster.groups, loweredRes.listings, lowerStep);
          }
        }

        cluster.groups.forEach(g => {
          const safeSecond = g.matchedSecondPrice != null ? g.matchedSecondPrice : null;
          const safeThird = g.matchedThirdPrice != null ? g.matchedThirdPrice : null;
          state.results.push({
            name: g.name, icon: g.icon || null, category: g.category, part: g.part,
            sellPrice: g.sellPrice, count: g.count, uids: g.uids || [],
            itemKey: g.itemKey || null, maxQty: g.maxQty || 999,
            selected: g.selected, stats: g.stats, scrolls: g.scrolls,
            floatTotal: g.floatTotal, floatDiffs: g.floatDiffs,
            listing: g.listing, matchType: g.matchType, diffs: g.diffs,
            loweredBy: g.loweredBy || null,
            skippedSmallLots: g.skippedSmallLots || [],
            marketCount: statsMeta.marketCount,
            marketMedian: statsMeta.marketMedian,
            marketSecondPrice: safeSecond,
            marketThirdPrice: safeThird,
            marketSellers: statsMeta.marketSellers,
            marketTopShare: statsMeta.marketTopShare,
            pagesScanned: res.pagesScanned,
            truncated: res.listings.length >= 20 && res.pagesScanned >= settings.maxPages
          });
          const myStatLog = g.selected.length ? g.selected.map(n => `${n}${g.stats[n] ?? 0}`).join('/') : '';
          const mktStatLog = g.listing && g.selected.length
            ? g.selected.map(n => `${n}${g.listing.stats[n] ?? '?'}`).join('/') : '';
          const myMeta = [myStatLog, g.scrolls != null ? `可升級${g.scrolls}次` : ''].filter(Boolean).join('・');
          const mktMeta = g.listing
            ? [mktStatLog, g.listing.scrolls != null ? `剩${g.listing.scrolls}格` : ''].filter(Boolean).join('・')
            : '';
          const skipLog = g.skippedSmallLots?.length
            ? `（略過 ${g.skippedSmallLots.length} 筆小量低價 ${g.skippedSmallLots.slice(0, 2).map(s => `${formatCompactPrice(s.price)}×${s.qty}`).join('、')}）`
            : '';
          addLog(
            `「${g.name}」×${g.count}${myMeta ? `（${myMeta}）` : ''}：` +
            (g.listing ? `${formatNumber(g.listing.price)}${skipLog}（市場 ${mktMeta || '同名'}）` : '查無市場價')
          );
        });

        state.compareProgress.done = i + 1;
        setStatus(`已完成 ${i + 1} / ${clusters.length} 組查詢`, i + 1, clusters.length);
        renderResults();

        if (i + 1 < clusters.length) {
          if (settings.querySpeed !== 'smooth' && settings.querySpeed !== 'none' && (i + 1) % 5 === 0) {
            setStatus('擬人節奏：短暫休息後繼續…', i + 1, clusters.length);
            await paceDelay(10000, 20000);
          } else {
            await paceDelay(4500, 9000);
          }
        }
      }

      state.compareProgress = null;
      saveSession();
      setStatus(`比價完成，共 ${state.results.length} 項結果`, 1, 1);
      addLog(`全部比價完成，共 ${state.results.length} 項結果。`);
      if (!state.stall) refreshStall(true).catch(() => {});
      renderResults();
    } catch (err) {
      state.compareProgress = null;
      addLog(`比價中止：${err.message}`);
      setStatus('已停止比價');
      renderResults();
    } finally {
      state.running = false;
      updateFooterUI();
    }
  }

  function diagnoseBackpack() {
    const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,[role="heading"]'))
      .filter(h => !inPanel(h)).map(h => norm(h.textContent)).filter(Boolean);
    const candidates = backpackCandidates(false);
    const domListings = currentDomListings();
    addLog(`=== 系統診斷 v${VERSION} ===`);
    addLog(`標題：[${headings.join('、') || '無'}]`);
    addLog(`辨識裝備格：${candidates.length} 件（略過空格 ${candidates.skippedEmpty || 0} 格）`);
    if (candidates.length) {
      addLog(`前 10 件：[${candidates.slice(0, 10).map(c => c.name).join('、')}]`);
    }
    if (domListings.length) {
      addLog(`目前畫面市場商品（共 ${domListings.length} 筆，前 3 筆解析測試）：`);
      domListings.slice(0, 3).forEach(l => {
        addLog(`  • ${l.name}｜${statsToText(l.stats)}｜剩 ${l.scrolls ?? '?'} 格｜${formatNumber(l.price)}｜賣家 ${l.seller || '?'}`);
      });
    }
    if (jsonRecords.length) {
      addLog(`同源 JSON 請求紀錄（共 ${jsonRecords.length} 筆）：`);
      jsonRecords.forEach(r => {
        addLog(`${r.equipmentLike ? '★ ' : '• '}${r.method} ${r.pathname}${r.queryKeys.length ? `?${r.queryKeys.join('&')}` : ''} ×${r.count} ${r.shape}`);
      });
    } else {
      addLog('尚未攔截到同源 JSON 請求，可先切換遊戲分頁後再點診斷。');
    }
  }

  function copyLogs() {
    const text = state.logs.join('\n');
    if (!text) { addLog('目前沒有日誌可複製。'); return; }
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      addLog(`已複製診斷日誌（${text.length} 字）。`);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => addLog(`已複製診斷日誌（${text.length} 字）。`), fallback);
    } else {
      fallback();
    }
  }

  /* ==========================================================================
   * 9.5 交易所小幫手引擎（自動導航、即時行情讀取、三策略自動買賣與風控）
   * ========================================================================== */
  function loadExHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem(EX_HISTORY_KEY) || '[]');
      if (Array.isArray(saved)) state.ex.history = saved.slice(0, 200);
    } catch (_) { /* ignore */ }
    try {
      const meta = JSON.parse(localStorage.getItem(EX_META_KEY) || '{}');
      if (meta && typeof meta === 'object') {
        if (meta.botMeta && typeof meta.botMeta === 'object') state.ex.botMeta = meta.botMeta;
        if (meta.simPositions && typeof meta.simPositions === 'object') state.ex.simPositions = meta.simPositions;
        if (Array.isArray(meta.pendingOrders)) state.ex.pendingOrders = meta.pendingOrders;
        if (Number.isFinite(meta.pendingUpdatedAt)) state.ex.pendingUpdatedAt = meta.pendingUpdatedAt;
      }
    } catch (_) { /* ignore */ }
    try {
      const gh = JSON.parse(localStorage.getItem(EX_GAME_HISTORY_KEY) || '[]');
      if (Array.isArray(gh)) state.ex.gameHistory = gh.slice(0, 100);
    } catch (_) { /* ignore */ }
  }

  function saveExHistory() {
    try {
      localStorage.setItem(EX_HISTORY_KEY, JSON.stringify(state.ex.history.slice(0, 200)));
    } catch (_) { /* ignore */ }
  }

  function saveExMeta() {
    try {
      localStorage.setItem(EX_META_KEY, JSON.stringify({
        botMeta: state.ex.botMeta,
        simPositions: state.ex.simPositions,
        pendingOrders: state.ex.pendingOrders,
        pendingUpdatedAt: state.ex.pendingUpdatedAt
      }));
    } catch (_) { /* ignore */ }
  }

  function saveExGameHistory() {
    try {
      localStorage.setItem(EX_GAME_HISTORY_KEY, JSON.stringify(state.ex.gameHistory.slice(0, 100)));
    } catch (_) { /* ignore */ }
  }

  function exDailyPnl(scope = null) {
    const mode = scope || (settings.ex.dryRun ? 'sim' : 'real');
    const today = new Date().toLocaleDateString('zh-TW');
    return state.ex.history.reduce((sum, h) => {
      if (new Date(h.closedAt).toLocaleDateString('zh-TW') !== today) return sum;
      if (mode === 'real' && h.simulated) return sum;
      if (mode === 'sim' && !h.simulated) return sum;
      return sum + (Number(h.pnl) || 0);
    }, 0);
  }

  function normalizeTradeTag(tag) {
    const t = String(tag || '').trim();
    if (/賭狗/.test(t)) return '賭狗';
    if (/分析/.test(t)) return '分析建議';
    return t;
  }

  function buildHistoryRecord(pos, exitPrice, grossPnl, grossRoiPct, reason, isSim, tagOverride = null) {
    const closeFeeMeta = calcFeeMeta(pos.margin, pos.leverage);
    const gPnl = Number.isFinite(Number(grossPnl)) ? Math.round(Number(grossPnl)) : 0;
    const gRoi = Number.isFinite(Number(grossRoiPct)) ? Number(grossRoiPct) : 0;
    const netPnl = gPnl - closeFeeMeta.roundTripFee;
    const netRoi = gRoi - closeFeeMeta.breakEvenRoi;
    const tag = normalizeTradeTag(tagOverride != null ? tagOverride : (pos.tag || (/賭狗/.test(reason || '') ? '賭狗' : '')));
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      symbol: pos.symbol,
      side: pos.side,
      leverage: pos.leverage,
      margin: pos.margin,
      entryPrice: pos.entryPrice,
      exitPrice,
      roiPct: Math.round(netRoi * 100) / 100,
      pnl: netPnl,
      grossPnl: gPnl,
      fee: closeFeeMeta.roundTripFee,
      feeEstimated: true,
      tag,
      reason,
      simulated: !!isSim,
      openedAt: pos.openedAt || Date.now(),
      closedAt: Date.now()
    };
  }

  async function ensureExchangeSymbol(targetCode, waitMs = 700) {
    readExchangeSnapshot();
    if (!targetCode) return false;
    if (state.ex.symbol === targetCode) return true;
    const sel = document.getElementById('exSymbol');
    if (!sel) throw new Error('找不到幣種選單 (#exSymbol)');
    const opt = Array.from(sel.options || []).find(o => {
      const txt = norm(o.textContent);
      return o.value === targetCode || txt.startsWith(targetCode) || txt.includes(targetCode);
    });
    if (!opt) throw new Error(`找不到幣種選項 ${targetCode}`);
    sel.value = opt.value;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    state.ex.priceHistory = [];
    state.ex.lastMaRelation = null;
    state.ex.lastGridIdx = null;
    await sleep(waitMs);
    readExchangeSnapshot();
    return state.ex.symbol === targetCode || sel.value === opt.value;
  }

  function exClickSafe(el) {
    if (!el) throw new Error('找不到交易所控制項');
    if (el.id && EX_FORBIDDEN_IDS.includes(el.id)) {
      throw new Error(`資金安全攔截：禁止自動點擊 #${el.id}`);
    }
    const name = buttonName(el);
    if (EX_FORBIDDEN_RE.test(name)) {
      throw new Error(`資金安全攔截：禁止自動點擊「${name}」`);
    }
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (_) { /* ignore */ }
    el.click();
  }

  async function switchExchangeSymbol(targetCode) {
    if (state.ex.running) {
      addLog('自動交易運行中，請先停止再切換幣種。');
      return false;
    }
    try {
      const ok = await ensureExchangeSymbol(targetCode, 450);
      if (ok) {
        addLog(`已切換交易對至 ${targetCode}`);
        renderExchangeViews();
        setStatus(`已切換至 ${state.ex.symbol || targetCode}（現價 ${state.ex.price ?? '讀取中'}）`);
      }
      return ok;
    } catch (err) {
      addLog(`切換交易對失敗：${err.message}`);
      return false;
    }
  }

  function findClickableByText(matcher, root) {
    const scope = root || document;
    const els = Array.from(scope.querySelectorAll('button, a, [role="button"], [role="tab"]'))
      .filter(el => !inPanel(el) && isVisible(el));
    for (const el of els) {
      const t = norm(el.textContent || el.getAttribute('aria-label') || '');
      if (typeof matcher === 'function' ? matcher(t, el) : t === matcher) return el;
    }
    return null;
  }

  function isDepositModalOpen() {
    return !!findClickableByText(t => t === '直接進入');
  }

  function isOnExchangePage() {
    if (isDepositModalOpen()) return false;
    const goBtn = document.getElementById('exGo');
    const lastEl = document.getElementById('exLast');
    if (goBtn && isVisible(goBtn) && lastEl && isVisible(lastEl)) return true;
    const hasOpenLong = !!findClickableByText(t => t === '開多' || /^開多\s*[/／]/.test(t));
    const hasOpenShort = !!findClickableByText(t => t === '開空' || /^開空\s*[/／]/.test(t));
    return hasOpenLong && hasOpenShort;
  }

  function hasExchangeEntryControls() {
    if (findClickableByText(t => t === '直接進入')) return true;
    if (findClickableByText(t => t.includes('交易所') && t.length <= 10 && !t.includes('餘額'))) return true;
    if (findClickableByText(t => t === '休閒娛樂' || (t.includes('休閒娛樂') && t.length <= 8))) return true;
    return false;
  }

  function safeRefreshExchangeUiAfterEnter() {
    const active = document.activeElement;
    const isTypingInPanel = !!(active && inPanel(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName));
    if (isTypingInPanel) {
      const viewEl = active.closest('[data-view]');
      const activeView = viewEl ? viewEl.getAttribute('data-view') : '';
      if (activeView !== 'ex_dash') renderExchangeDash();
      if (activeView !== 'ex_analysis') renderExchangeAnalysis();
      if (activeView !== 'ex_degen') renderExchangeDegen();
      renderExchangeHistory();
      renderNav();
      updateFooterUI();
      return;
    }
    renderExchangeViews();
  }

  async function maybeAutoEnterExchange(trigger = 'switch', opts = {}) {
    if (!settings.ex.autoEnterOnSwitch) return false;
    if (settings.activeModule !== 'exchange') return false;
    if (settings.minimized && !opts.ignoreMinimized) return false;
    if (state.running || state.ex.busy || state.ex.entering) return false;
    if (!opts.ignoreCooldown && Date.now() - (state.ex.lastAutoEnterAt || 0) < 3000) return false;

    readExchangeSnapshot();
    if (isOnExchangePage()) return true;

    // 剛重新整理網頁時先等遊戲頂部導覽出現，避免在載入/登入畫面誤噴錯誤日誌
    if (opts.waitForNavMs && opts.waitForNavMs > 0) {
      const ready = await waitFor(() => isOnExchangePage() || hasExchangeEntryControls(), opts.waitForNavMs);
      if (!ready) return false;
      if (settings.activeModule !== 'exchange' || settings.minimized || state.running || state.ex.busy || state.ex.entering) {
        return false;
      }
      if (isOnExchangePage()) {
        readExchangeSnapshot();
        safeRefreshExchangeUiAfterEnter();
        return true;
      }
    } else if (!hasExchangeEntryControls()) {
      return false;
    }

    state.ex.lastAutoEnterAt = Date.now();
    return enterExchange({ auto: true, trigger });
  }

  async function enterExchange(opts = {}) {
    if (state.ex.entering) return false;
    if (isOnExchangePage()) {
      readExchangeSnapshot();
      if (!opts.auto) {
        addLog('目前已在交易所交易畫面。');
        setStatus('已在交易所畫面');
      }
      safeRefreshExchangeUiAfterEnter();
      return true;
    }

    state.ex.entering = true;
    if (settings.activeModule === 'exchange' && state.page === 'ex_dash') {
      safeRefreshExchangeUiAfterEnter();
    }
    const reasonTag = opts.auto ? '自動導航（切入小幫手）' : '自動導航';
    addLog(`開始${reasonTag}：休閒娛樂 → 交易所 → 直接進入…`);
    setStatus(opts.auto ? '正在自動進入交易所…' : '正在前往交易所…');

    try {
      // 步驟 1：若已在「帶入資金」視窗，直接點「直接進入」
      let directBtn = findClickableByText(t => t === '直接進入');
      if (directBtn) {
        exClickSafe(directBtn);
        await waitFor(() => isOnExchangePage(), 6000);
        readExchangeSnapshot();
        setStatus('已進入交易所');
        addLog('已點擊「直接進入」，成功進入交易所。');
        return true;
      }

      // 步驟 2：若「交易所」按鈕不在畫面上，先點擊頂部「休閒娛樂」
      let exTabBtn = findClickableByText(t => t.includes('交易所') && t.length <= 10 && !t.includes('餘額'));
      if (!exTabBtn) {
        const leisureBtn = findClickableByText(t => t === '休閒娛樂' || (t.includes('休閒娛樂') && t.length <= 8));
        if (!leisureBtn) throw new Error('畫面上找不到「休閒娛樂」按鈕');
        exClickSafe(leisureBtn);
        addLog('已點擊「休閒娛樂」，等待選單載入…');
        await humanDelay(600, 1100);
        exTabBtn = await waitFor(
          () => findClickableByText(t => t.includes('交易所') && t.length <= 10 && !t.includes('餘額')),
          6000
        );
      }

      if (!exTabBtn) throw new Error('進入休閒娛樂後找不到「交易所」按鈕');
      exClickSafe(exTabBtn);
      addLog('已點擊「交易所」，等待帶入資金視窗或交易介面…');
      await humanDelay(700, 1300);

      // 步驟 3：等待「直接進入」按鈕或直接進入交易畫面
      const arrived = await waitFor(() => {
        if (isDepositModalOpen()) return 'modal';
        if (isOnExchangePage()) return 'ready';
        return null;
      }, 7000);

      if (arrived === 'modal') {
        await humanDelay(400, 800);
        directBtn = findClickableByText(t => t === '直接進入');
        if (directBtn) {
          exClickSafe(directBtn);
          addLog('偵測到「帶入資金」視窗，已自動點擊「直接進入」。');
          await waitFor(() => isOnExchangePage(), 6000);
        }
      }

      await humanDelay(500, 900);
      readExchangeSnapshot();
      if (isOnExchangePage()) {
        setStatus('已進入交易所畫面');
        addLog(`已進入交易所（${state.ex.symbol || '未知幣種'}，現價 ${state.ex.price ?? '讀取中'}）。`);
        return true;
      }
      throw new Error('未能確認進入交易所主畫面');
    } catch (err) {
      addLog(`進入交易所失敗：${err.message}`);
      setStatus(`進入失敗：${err.message}`);
      return false;
    } finally {
      state.ex.entering = false;
      readExchangeSnapshot();
      safeRefreshExchangeUiAfterEnter();
    }
  }

  function parseRealPositionsFromDom() {
    const list = [];
    const seen = new Set();
    const posListEl = document.getElementById('exPosList');
    const roots = posListEl ? [posListEl] : [document];

    const closeBtns = [];
    roots.forEach(r => {
      r.querySelectorAll('button, [role="button"]').forEach(btn => {
        if (!inPanel(btn) && isVisible(btn) && norm(btn.textContent) === '平倉') {
          closeBtns.push(btn);
        }
      });
    });

    closeBtns.forEach(btn => {
      let card = btn.parentElement;
      let matchedText = '';
      let mHead = null;
      for (let d = 0; d < 6 && card && card !== document.body; d++) {
        const txt = spacedText(card);
        if (txt.length > 420) break;
        const m = txt.match(/([A-Z0-9]{2,10}USDT)\s*[·・]\s*(多|空)\s*(\d+)x/i) ||
          txt.match(/\b(BTC|ETH|SOL)\s+(多|空)\s*(\d+)x/i);
        if (m) {
          mHead = m;
          matchedText = txt;
          break;
        }
        card = card.parentElement;
      }
      if (!mHead) return;
      const rawSym = mHead[1].toUpperCase();
      const symbol = rawSym.endsWith('USDT') ? rawSym : `${rawSym}USDT`;
      const side = mHead[2] === '多' ? 'long' : 'short';
      const leverage = parseInt(mHead[3], 10) || 5;
      const sig = `${symbol}|${side}`;
      if (seen.has(sig)) return;
      seen.add(sig);

      const mMargin = matchedText.match(/保證金\s*([\d,]+)/);
      const mEntry = matchedText.match(/開倉\s*([\d,]+(?:\.\d+)?)/);
      const mLiq = matchedText.match(/強平\s*([\d,]+(?:\.\d+)?)/);
      const mTp = matchedText.match(/止盈\s*([\d,]+(?:\.\d+)?)/);
      const mSl = matchedText.match(/止損\s*([\d,]+(?:\.\d+)?)/);
      const mPnl = matchedText.match(/([+\-−][\d,]+)\s*楓幣/);
      const mRoi = matchedText.match(/([+\-−]\d+(?:\.\d+)?%)/);

      const margin = mMargin ? parseInt(mMargin[1].replace(/,/g, ''), 10) : 0;
      const entryPrice = mEntry ? parseFloat(mEntry[1].replace(/,/g, '')) : 0;
      const liqPrice = mLiq ? parseFloat(mLiq[1].replace(/,/g, '')) : 0;
      const tpPrice = mTp ? parseFloat(mTp[1].replace(/,/g, '')) : 0;
      const slPrice = mSl ? parseFloat(mSl[1].replace(/,/g, '')) : 0;
      const pnlVal = mPnl ? parseInt(mPnl[1].replace(/,/g, '').replace('−', '-'), 10) : null;
      const roiVal = mRoi ? parseFloat(mRoi[1].replace('%', '').replace('−', '-')) : null;

      list.push({
        symbol,
        side,
        leverage,
        margin: Number.isFinite(margin) ? margin : 0,
        entryPrice: Number.isFinite(entryPrice) ? entryPrice : 0,
        liqPrice: Number.isFinite(liqPrice) ? liqPrice : 0,
        tpPrice: Number.isFinite(tpPrice) ? tpPrice : 0,
        slPrice: Number.isFinite(slPrice) ? slPrice : 0,
        pnl: Number.isFinite(pnlVal) ? pnlVal : null,
        roiPct: Number.isFinite(roiVal) ? roiVal : null,
        pnlText: mPnl ? `${mPnl[1]} 楓幣` : '',
        roiText: mRoi ? mRoi[1] : '',
        simulated: false
      });
    });

    return list;
  }


  function spacedText(el) {
    if (!el) return '';
    try {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      const parts = [];
      let n;
      while ((n = walker.nextNode())) {
        const t = String(n.nodeValue || '').trim();
        if (t) parts.push(t);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    } catch (_) {
      return norm(el.textContent || '');
    }
  }

  function isElementShown(el) {
    if (!isVisible(el)) return false;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    } catch (_) { /* ignore */ }
    return true;
  }

  function findOrdersDrawer() {
    // 關鍵修復：避開下單表單內的「計劃委託」按鈕，改從抽屜專屬的「歷史」或帶數字「計劃委託 N」往上尋找
    const allBtns = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"]'))
      .filter(el => !inPanel(el) && isElementShown(el));
    const histBtns = allBtns.filter(el => /^歷史$/.test(norm(el.textContent || el.getAttribute('aria-label') || '')));
    const planNumBtns = allBtns.filter(el => /^計劃委託\s*\d+$/.test(norm(el.textContent || el.getAttribute('aria-label') || '')));
    const posNumBtns = allBtns.filter(el => /^持倉\s*\d+$/.test(norm(el.textContent || el.getAttribute('aria-label') || '')));
    const anchors = histBtns.length ? histBtns : (planNumBtns.length ? planNumBtns : posNumBtns);

    for (const anchor of anchors) {
      let cur = anchor.parentElement;
      for (let d = 0; d < 8 && cur && cur !== document.body; d++) {
        if (cur.id === 'exRoot' || cur.id === 'exchangeHost') break;
        try {
          const cs = window.getComputedStyle(cur);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) {
            cur = null;
            break;
          }
        } catch (_) { /* ignore */ }
        const posBtn = findClickableByText(t => /^持倉\s*\d*$/.test(t), cur);
        const planBtn = findClickableByText(t => /^計劃委託\s*\d*$/.test(t), cur);
        const histBtn = findClickableByText(t => /^歷史$/.test(t), cur);
        const closeBtn = findClickableByText(t => t === '✕' || t === '×' || t === '關閉', cur);
        if (posBtn && planBtn && histBtn && closeBtn) {
          const rect = cur.getBoundingClientRect();
          if (rect.top < window.innerHeight - 10 && rect.bottom > 20) return cur;
        }
        cur = cur.parentElement;
      }
      const dlg = anchor.closest('[role="dialog"], dialog');
      if (dlg && !inPanel(dlg) && isElementShown(dlg)) {
        const rect = dlg.getBoundingClientRect();
        if (rect.top < window.innerHeight - 10 && rect.bottom > 20) return dlg;
      }
    }
    return null;
  }

  function findOrdersDrawerCloseBtn(drawer) {
    if (!drawer) return null;
    return findClickableByText(t => t === '✕' || t === '×' || t === '關閉', drawer);
  }

  function parsePendingOrdersFromDom(drawer) {
    const scope = drawer || findOrdersDrawer();
    if (!scope) return null;
    const cancelBtns = Array.from(scope.querySelectorAll('button, [role="button"]'))
      .filter(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '撤單');
    if (!cancelBtns.length) {
      const pTab = findClickableByText(t => /^計劃委託\s*\d*$/.test(t), scope);
      if (pTab && /^計劃委託\s*0$/.test(norm(pTab.textContent || ''))) return [];
      const onPlanEmpty = /尚無.*委託|沒有.*委託|暫無.*掛單|目前沒有.*委託|目前沒有.*掛單/.test(norm(scope.textContent || ''));
      return onPlanEmpty ? [] : null;
    }

    const list = [];
    const seen = new Set();
    cancelBtns.forEach(btn => {
      let card = btn.parentElement;
      let matchedText = '';
      let mHead = null;
      for (let d = 0; d < 6 && card && card !== scope && card !== document.body; d++) {
        const txt = spacedText(card);
        if (txt.length > 420) break;
        const m = txt.match(/([A-Z0-9]{2,10}USDT)\s*[·・]\s*計劃(?:開|買)?(多|空)\s*(\d+)x/i);
        if (m) {
          mHead = m;
          matchedText = txt;
          break;
        }
        card = card.parentElement;
      }
      if (!mHead) return;
      const symbol = mHead[1].toUpperCase();
      const ticker = symbol.replace(/USDT$/i, '');
      const side = mHead[2] === '多' ? 'long' : 'short';
      const leverage = parseInt(mHead[3], 10) || 5;

      const mTrig = matchedText.match(/觸發價\s*([\d,]+(?:\.\d+)?)/);
      const mDir = matchedText.match(/[（(](漲到|跌到)[）)]/);
      const mMargin = matchedText.match(/本金\s*([\d,]+)/);
      const mFee = matchedText.match(/手續費\s*([\d,]+)/);
      const mTpSl = matchedText.match(/止盈\s*[/／]\s*止損\s*([\d,]+(?:\.\d+)?|—|-|無)\s*[/／]\s*([\d,]+(?:\.\d+)?|—|-|無)/);

      const triggerPrice = mTrig ? parseFloat(mTrig[1].replace(/,/g, '')) : 0;
      const triggerDir = mDir ? mDir[1] : (side === 'short' ? '漲到' : '跌到');
      const margin = mMargin ? parseInt(mMargin[1].replace(/,/g, ''), 10) : 0;
      const fee = mFee ? parseInt(mFee[1].replace(/,/g, ''), 10) : 0;
      const tpPrice = mTpSl && /\d/.test(mTpSl[1]) ? parseFloat(mTpSl[1].replace(/,/g, '')) : 0;
      const slPrice = mTpSl && /\d/.test(mTpSl[2]) ? parseFloat(mTpSl[2].replace(/,/g, '')) : 0;

      const sig = `${symbol}|${side}|${leverage}|${triggerPrice}|${margin}`;
      if (seen.has(sig)) return;
      seen.add(sig);

      list.push({
        symbol, ticker, side, leverage,
        triggerPrice: Number.isFinite(triggerPrice) ? triggerPrice : 0,
        triggerDir,
        margin: Number.isFinite(margin) ? margin : 0,
        fee: Number.isFinite(fee) ? fee : 0,
        tpPrice: Number.isFinite(tpPrice) ? tpPrice : 0,
        slPrice: Number.isFinite(slPrice) ? slPrice : 0
      });
    });
    return list;
  }

  function parseGameHistoryFromDom(drawer) {
    const scope = drawer || findOrdersDrawer();
    if (!scope) return null;
    const nodes = Array.from(scope.querySelectorAll('div, li, article'));
    const rawMatches = [];
    const seen = new Set();

    nodes.forEach(el => {
      if (inPanel(el) || !isVisible(el)) return;
      const txt = spacedText(el);
      if (txt.length < 25 || txt.length > 260) return;
      if (!txt.includes('手續費') || !/[→\->]/.test(txt) || !/\d{4}\/\d{1,2}\/\d{1,2}/.test(txt)) return;
      const timeMatches = txt.match(/\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}:\d{2}/g);
      if (!timeMatches || timeMatches.length !== 1) return;

      const mHead = txt.match(/\b([A-Z0-9]{2,10})(?:USDT)?\s+(多|空)\s*(\d+)x\s*[·・]\s*([^+\-−\d·・]+?)\s*([+\-−]?[\d,]+)(?=\s*\d{4}\/\d{1,2}\/\d{1,2})/i);
      const mEntry = txt.match(/開\s*([\d,]+(?:\.\d+)?)\s*[→\->]+\s*平\s*([\d,]+(?:\.\d+)?)/);
      const mFee = txt.match(/手續費\s*([\d,]+)/);
      const mFund = txt.match(/資金費\s*([+\-−]?[\d,]+)/);
      if (!mHead || !mEntry) return;

      const rawSym = mHead[1].toUpperCase();
      const symbol = rawSym.endsWith('USDT') ? rawSym : `${rawSym}USDT`;
      const ticker = symbol.replace(/USDT$/i, '');
      const side = mHead[2] === '多' ? 'long' : 'short';
      const leverage = parseInt(mHead[3], 10) || 5;
      const actionText = norm(mHead[4]);
      const pnl = parseInt(mHead[5].replace(/,/g, '').replace('−', '-'), 10);
      const closedAtText = timeMatches[0];
      const tp = closedAtText.split(/[\s/:]+/).map(Number);
      const closedAt = tp.length >= 6 ? new Date(tp[0], tp[1] - 1, tp[2], tp[3], tp[4], tp[5]).getTime() : Date.now();
      const entryPrice = parseFloat(mEntry[1].replace(/,/g, '')) || 0;
      const exitPrice = parseFloat(mEntry[2].replace(/,/g, '')) || 0;
      const fee = mFee ? (parseInt(mFee[1].replace(/,/g, ''), 10) || 0) : 0;
      const fundingFee = mFund ? (parseInt(mFund[1].replace(/,/g, '').replace('−', '-'), 10) || 0) : 0;
      if (!Number.isFinite(pnl)) return;

      const sig = `${symbol}|${side}|${leverage}|${closedAtText}|${pnl}`;
      if (seen.has(sig)) return;
      seen.add(sig);

      rawMatches.push({
        symbol, ticker, side, leverage, actionText,
        closedAtText, closedAt, entryPrice, exitPrice,
        pnl, fee, fundingFee,
        grossPnl: pnl + fee + fundingFee
      });
    });

    if (!rawMatches.length) {
      const emptyTxt = /尚無.*歷史|沒有.*紀錄|暫無.*紀錄/.test(norm(scope.textContent || ''));
      return emptyTxt ? [] : null;
    }
    rawMatches.sort((a, b) => b.closedAt - a.closedAt);
    return rawMatches;
  }

  function passiveReadOpenOrdersDrawer() {
    const drawer = findOrdersDrawer();
    if (!drawer) return false;
    let changed = false;
    const cancelVisible = Array.from(drawer.querySelectorAll('button, [role="button"]'))
      .some(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '撤單');
    if (cancelVisible) {
      const parsed = parsePendingOrdersFromDom(drawer);
      if (Array.isArray(parsed)) {
        const prevSig = JSON.stringify(state.ex.pendingOrders);
        const nextSig = JSON.stringify(parsed);
        state.ex.pendingOrders = parsed;
        state.ex.pendingUpdatedAt = Date.now();
        if (prevSig !== nextSig) {
          saveExMeta();
          changed = true;
        }
      }
    } else if (/手續費/.test(drawer.textContent || '') && /\d{4}\/\d{1,2}\/\d{1,2}/.test(drawer.textContent || '')) {
      const gh = parseGameHistoryFromDom(drawer);
      if (Array.isArray(gh) && gh.length) {
        const prevSig = state.ex.gameHistory.map(x => `${x.symbol}|${x.closedAtText}|${x.pnl}`).join(',');
        const nextSig = gh.map(x => `${x.symbol}|${x.closedAtText}|${x.pnl}`).join(',');
        state.ex.gameHistory = gh;
        state.ex.gameHistoryUpdatedAt = Date.now();
        if (prevSig !== nextSig) {
          saveExGameHistory();
          changed = true;
        }
      }
    }
    return changed;
  }

  function analyzePendingConflicts() {
    const pending = state.ex.pendingOrders || [];
    const realPos = state.ex.realPositions || [];
    const avail = state.ex.balance != null ? state.ex.balance : 0;
    const totalMargin = pending.reduce((s, o) => s + (o.margin || 0), 0);
    const totalOpenFee = pending.reduce((s, o) => s + (o.fee || 0), 0);
    const bySym = {};
    pending.forEach((o, i) => {
      if (!bySym[o.symbol]) bySym[o.symbol] = [];
      bySym[o.symbol].push({ o, i });
    });

    const warningsByIdx = pending.map(() => []);
    Object.keys(bySym).forEach(sym => {
      const group = bySym[sym];
      const hasLong = group.some(x => x.o.side === 'long');
      const hasShort = group.some(x => x.o.side === 'short');
      if (group.length > 1) {
        group.forEach(x => warningsByIdx[x.i].push(hasLong && hasShort ? '同幣多空雙向掛單' : `同幣重複 ${group.length} 張`));
      }
      const pos = realPos.find(p => p.symbol === sym);
      if (pos) {
        group.forEach(x => {
          warningsByIdx[x.i].push(pos.side !== x.o.side ? `與現有${pos.side === 'long' ? '多單' : '空單'}反向` : '成交將同向加倉');
        });
      }
    });

    const overBalance = avail > 0 && totalMargin > avail;
    return { totalMargin, totalOpenFee, overBalance, warningsByIdx, count: pending.length };
  }

  function getPendingConflictNoteForOrder(order) {
    const list = (state.ex.pendingOrders || []).filter(p => p.symbol === order.symbol);
    if (!list.length) return '';
    const sameSide = list.filter(p => p.side === order.side);
    const oppSide = list.filter(p => p.side !== order.side);
    const parts = [];
    if (sameSide.length) {
      parts.push(`已有同向 ${order.ticker} 掛單（@${sameSide.map(p => `${formatExPrice(p.triggerPrice)}`).join('/')}）`);
    }
    if (oppSide.length) {
      parts.push(`已有反向 ${order.ticker} 掛單（@${oppSide.map(p => `${formatExPrice(p.triggerPrice)}`).join('/')}）`);
    }
    return parts.length ? `📌 掛單提醒：${parts.join('；')}` : '';
  }

  async function syncOrdersFromDrawer(opts = {}) {
    if (state.ex.syncingOrders || state.ex.busy) return false;
    if (!isOnExchangePage()) {
      if (!opts.silent) {
        const ok = await enterExchange();
        if (!ok) return false;
      } else {
        return false;
      }
    }
    const orderBtn = document.getElementById('exOrdersBtn') || findClickableByText(t => t.includes('訂單') && t.length <= 12);
    if (!orderBtn) {
      if (!opts.silent) addLog('找不到 #exOrdersBtn（訂單）按鈕，無法同步列表。');
      return false;
    }

    const wasAlreadyOpen = !!findOrdersDrawer();
    state.ex.syncingOrders = true;
    renderExchangeDash();
    renderExchangeHistory();

    try {
      let drawer = findOrdersDrawer();
      if (!drawer) {
        exClickSafe(orderBtn);
        drawer = await waitFor(() => findOrdersDrawer(), 3500);
        if (!drawer) throw new Error('未能開啟「訂單」抽屜');
        await sleep(220);
      }

      const activeDrawer1 = findOrdersDrawer() || drawer;
      const posTab = findClickableByText(t => /^持倉\s*\d*$/.test(t), activeDrawer1);
      if (posTab) {
        exClickSafe(posTab);
        await humanDelay(260, 420);
      }
      readExchangeSnapshot();

      const activeDrawer2 = findOrdersDrawer() || drawer;
      const planTab = findClickableByText(t => /^計劃委託\s*\d*$/.test(t), activeDrawer2);
      if (planTab) {
        exClickSafe(planTab);
        await sleep(220);
        const pending = await waitFor(() => {
          const dNow = findOrdersDrawer() || activeDrawer2;
          return parsePendingOrdersFromDom(dNow);
        }, 1800);
        if (Array.isArray(pending)) {
          state.ex.pendingOrders = pending;
          state.ex.pendingUpdatedAt = Date.now();
        }
      }

      if (opts.includeHistory !== false) {
        const activeDrawer3 = findOrdersDrawer() || drawer;
        const histTab = findClickableByText(t => /^歷史$/.test(t), activeDrawer3);
        if (histTab) {
          exClickSafe(histTab);
          await sleep(220);
          const gh = await waitFor(() => {
            const dNow = findOrdersDrawer() || activeDrawer3;
            return parseGameHistoryFromDom(dNow);
          }, 1800);
          if (Array.isArray(gh)) {
            state.ex.gameHistory = gh;
            state.ex.gameHistoryUpdatedAt = Date.now();
            saveExGameHistory();
          }
        }
      }

      saveExMeta();
      if (!wasAlreadyOpen) {
        const closeBtn = findOrdersDrawerCloseBtn(findOrdersDrawer() || drawer);
        if (closeBtn) {
          try { exClickSafe(closeBtn); } catch (_) { /* ignore */ }
          await humanDelay(180, 300);
        }
      }

      const conf = analyzePendingConflicts();
      if (!opts.silent) {
        addLog(`已同步訂單抽屜：持倉 ${state.ex.realPositions.length} 筆、計劃委託 ${state.ex.pendingOrders.length} 張（總本金 ${formatCompactPrice(conf.totalMargin)}${conf.overBalance ? ' ⚠️超過餘額' : ''}）、歷史 ${state.ex.gameHistory.length} 筆。`);
        setStatus(`同步完成：持倉 ${state.ex.realPositions.length}｜掛單 ${state.ex.pendingOrders.length}｜歷史 ${state.ex.gameHistory.length}`);
      }
      return true;
    } catch (err) {
      if (!opts.silent) {
        addLog(`同步訂單抽屜失敗：${err.message}`);
        setStatus(`同步失敗：${err.message}`);
      }
      return false;
    } finally {
      state.ex.syncingOrders = false;
      renderExchangeViews();
    }
  }

  async function cancelPendingOrder(order) {
    if (!order || state.ex.busy || state.ex.syncingOrders) return false;
    if (!isOnExchangePage()) {
      const ok = await enterExchange();
      if (!ok) return false;
    }
    const okConfirm = window.confirm(
      `【確認撤單】\n\n` +
      `• ${order.symbol} ${order.side === 'long' ? '計劃開多' : '計劃開空'} ${order.leverage}x\n` +
      `• 觸發價：${formatExPrice(order.triggerPrice)}（${order.triggerDir}）\n` +
      `• 本金：${formatNumber(order.margin)} 楓幣\n\n確定取消這張掛單嗎？`
    );
    if (!okConfirm) return false;

    state.ex.busy = true;
    renderExchangeDash();
    try {
      const wasOpen = !!findOrdersDrawer();
      let drawer = findOrdersDrawer();
      if (!drawer) {
        const orderBtn = document.getElementById('exOrdersBtn') || findClickableByText(t => t.includes('訂單') && t.length <= 12);
        if (!orderBtn) throw new Error('找不到 #exOrdersBtn（訂單）按鈕');
        exClickSafe(orderBtn);
        drawer = await waitFor(() => findOrdersDrawer(), 3500);
        if (!drawer) throw new Error('無法開啟「訂單」抽屜');
        await sleep(220);
      }
      const planTab = findClickableByText(t => /^計劃委託\s*\d*$/.test(t), drawer);
      if (!planTab) throw new Error('找不到「計劃委託」分頁');
      exClickSafe(planTab);
      await humanDelay(300, 480);

      const beforeCount = (parsePendingOrdersFromDom(drawer) || []).length;
      const cancelBtns = Array.from(drawer.querySelectorAll('button, [role="button"]'))
        .filter(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '撤單');
      let targetBtn = null;
      const sideWord = order.side === 'long' ? '多' : '空';
      const headRe = new RegExp(`${order.symbol}\\s*[·・]\\s*計劃(?:開|買)?${sideWord}\\s*${order.leverage}x`, 'i');
      const trigStr = formatExPrice(order.triggerPrice).replace(/,/g, '');

      for (const btn of cancelBtns) {
        let cur = btn.parentElement;
        for (let d = 0; d < 6 && cur && cur !== drawer; d++) {
          const txt = spacedText(cur);
          if (txt.length <= 420 && headRe.test(txt)) {
            const mT = txt.match(/觸發價\s*([\d,]+(?:\.\d+)?)/);
            const tVal = mT ? mT[1].replace(/,/g, '') : '';
            if (!tVal || Number(tVal) === Number(trigStr) || Math.abs(Number(tVal) - Number(order.triggerPrice)) < 0.001) {
              targetBtn = btn;
              break;
            }
          }
          cur = cur.parentElement;
        }
        if (targetBtn) break;
      }
      if (!targetBtn) throw new Error(`找不到 ${order.symbol} @ ${order.triggerPrice} 的撤單按鈕`);

      exClickSafe(targetBtn);
      await humanDelay(320, 500);
      const cf = await waitFor(() => findClickableByText(t => /^(確認撤單|確認取消|確認|確定)$/.test(t)), 1100);
      if (cf) { exClickSafe(cf); await humanDelay(350, 550); }

      await waitFor(() => {
        const cur = parsePendingOrdersFromDom(drawer);
        return (Array.isArray(cur) && cur.length < beforeCount) ? true : null;
      }, 2800);

      const updated = parsePendingOrdersFromDom(drawer);
      if (Array.isArray(updated)) {
        state.ex.pendingOrders = updated;
        state.ex.pendingUpdatedAt = Date.now();
        saveExMeta();
      }
      if (!wasOpen) {
        const closeBtn = findOrdersDrawerCloseBtn(drawer);
        if (closeBtn) { try { exClickSafe(closeBtn); } catch (_) { /* ignore */ } }
      }
      readExchangeSnapshot();
      addLog(`已撤銷計劃委託：${order.symbol} ${order.side === 'long' ? '多' : '空'} ${order.leverage}x @ ${order.triggerPrice}`);
      setStatus(`已撤單 ${order.ticker} @ ${order.triggerPrice}`);
      return true;
    } catch (err) {
      addLog(`撤單失敗：${err.message}`);
      setStatus(`撤單失敗：${err.message}`);
      window.alert(`撤單未完成：${err.message}`);
      return false;
    } finally {
      state.ex.busy = false;
      renderExchangeViews();
    }
  }

  function getActivePosition(symbol) {
    const sym = symbol || state.ex.symbol;
    if (!sym) return null;
    if (settings.ex.dryRun) {
      return state.ex.simPositions[sym] || null;
    }
    const real = state.ex.realPositions.find(p => p.symbol === sym);
    if (!real) return null;
    const meta = state.ex.botMeta[sym] || {};
    return {
      ...real,
      tag: meta.tag || '',
      openedAt: meta.openedAt || Date.now(),
      peakRoi: meta.peakRoi ?? (real.roiPct || 0),
      simulated: false
    };
  }

  function readExchangeSnapshot() {
    const ex = state.ex;
    ex.hasDepositModal = isDepositModalOpen();
    ex.inExchange = isOnExchangePage();
    if (!ex.inExchange) return ex;

    // 1. 讀取幣種與可切換幣種清單（直連 #exSymbolText / #exSymbol）
    const symSel = document.getElementById('exSymbol');
    if (symSel && symSel.options && symSel.options.length) {
      ex.availableSymbols = Array.from(symSel.options).map(o => {
        const label = norm(o.textContent);
        const m = label.match(/([A-Z0-9]{2,10}USDT)/);
        return { value: o.value, label, code: m ? m[1] : (o.value || label) };
      });
    }
    const symTextEl = document.getElementById('exSymbolText');
    let nextSym = symTextEl ? norm(symTextEl.textContent) : '';
    if (!nextSym && symSel && symSel.selectedOptions?.[0]) {
      const m = norm(symSel.selectedOptions[0].textContent).match(/([A-Z0-9]{2,10}USDT)/);
      if (m) nextSym = m[1];
    }
    if (nextSym) {
      if (ex.symbol && ex.symbol !== nextSym) {
        ex.priceHistory = [];
        ex.lastMaRelation = null;
        ex.lastGridIdx = null;
      }
      ex.symbol = nextSym;
    }

    // 2. 讀取現價與 24h 漲跌幅（直連 #exLast / #exChange，支援全形減號 −）
    const lastEl = document.getElementById('exLast');
    if (lastEl) {
      const v = parseNumber(lastEl.textContent);
      if (v != null && v > 0) ex.price = v;
    }
    const changeEl = document.getElementById('exChange');
    if (changeEl) {
      ex.changeText = norm(changeEl.textContent);
    }

    // 3. 讀取交易所可用餘額（直連 #exAvail / #exWalletTop）
    const availEl = document.getElementById('exAvail') || document.getElementById('exWalletTop');
    if (availEl) {
      const bal = parseNumber(availEl.textContent);
      if (bal != null && bal >= 0) ex.balance = Math.floor(bal);
    }

    // 4. 讀取真實持倉數、未實現損益、強平價與各幣種真實持倉明細
    const posCountEl = document.getElementById('exPosCount');
    if (posCountEl) {
      const pc = parseInt(norm(posCountEl.textContent), 10);
      if (Number.isFinite(pc)) ex.realPosCount = pc;
    }
    const posSumEl = document.getElementById('exPosSum');
    ex.realPosSum = posSumEl ? norm(posSumEl.textContent) : '';

    const liqEl = document.getElementById('exEstLiq');
    ex.estLiq = liqEl ? norm(liqEl.textContent) : '';

    const orderBtn = document.getElementById('exOrdersBtn') || findClickableByText(t => t.includes('訂單') && t.length <= 10);
    if (orderBtn) {
      const om = norm(orderBtn.textContent).match(/(\d+)/);
      ex.orderBadge = om ? parseInt(om[1], 10) : 0;
      if (!posCountEl) ex.realPosCount = ex.orderBadge;
    }

    ex.realPositions = parseRealPositionsFromDom();
    if (ex.realPositions.length > ex.realPosCount) {
      ex.realPosCount = ex.realPositions.length;
    }
    ex.lastUpdatedAt = Date.now();
    return ex;
  }

  function calcOrderMargin() {
    const cfg = settings.ex;
    if (cfg.marginMode === 'pct') {
      const avail = state.ex.balance || 0;
      return Math.max(10000, Math.floor(avail * (cfg.marginPct / 100)));
    }
    return Math.max(10000, Math.floor(cfg.marginFixed || 0));
  }

  function calcFeeMeta(margin, leverage, tpRoiPct = 0, slRoiPct = 0) {
    const m = Math.max(0, Number(margin) || 0);
    const lev = Math.max(1, Number(leverage) || 1);
    const notional = m * lev;
    const openFee = Math.round(notional * EX_FEE_RATE_SIDE);
    const roundTripFee = Math.round(notional * EX_FEE_RATE_SIDE * 2);
    const breakEvenRoi = Number((lev * EX_FEE_RATE_SIDE * 2 * 100).toFixed(2));
    const rawMin = breakEvenRoi * 2.5;
    const suggestMinTpRoi = rawMin >= 3 ? Math.ceil(rawMin) : Math.ceil(rawMin * 2) / 2;
    const suggestNetRoi = Number((suggestMinTpRoi - breakEvenRoi).toFixed(1));
    const grossTpProfit = tpRoiPct > 0 ? Math.round(m * (tpRoiPct / 100)) : 0;
    const netTpProfit = tpRoiPct > 0 ? (grossTpProfit - roundTripFee) : 0;
    const netTpRoi = tpRoiPct > 0 ? Number((tpRoiPct - breakEvenRoi).toFixed(1)) : 0;
    const grossSlLoss = slRoiPct > 0 ? Math.round(m * (slRoiPct / 100)) : 0;
    const netSlLoss = slRoiPct > 0 ? (grossSlLoss + roundTripFee) : m;
    const netSlRoi = slRoiPct > 0 ? Number((slRoiPct + breakEvenRoi).toFixed(1)) : 100;
    return {
      notional, openFee, roundTripFee,
      breakEvenRoi, breakEvenMovePct: 0.10,
      suggestMinTpRoi, suggestNetRoi,
      grossTpProfit, netTpProfit, netTpRoi,
      grossSlLoss, netSlLoss, netSlRoi,
      tpBelowFee: tpRoiPct > 0 && tpRoiPct <= breakEvenRoi
    };
  }

  function calcBreakEvenPrice(entryPrice, side) {
    if (!entryPrice || entryPrice <= 0) return 0;
    const f = EX_FEE_RATE_SIDE;
    const raw = side === 'short'
      ? entryPrice * (1 - f) / (1 + f)
      : entryPrice * (1 + f) / (1 - f);
    return roundTriggerPrice(raw);
  }

  function evalFeeStatus(grossPnl, grossRoiPct, feeMeta) {
    const netPnl = Math.round(grossPnl - feeMeta.roundTripFee);
    const netRoiPct = Number((grossRoiPct - feeMeta.breakEvenRoi).toFixed(2));
    let label = '虧損中';
    let cls = 'hub-pnl-neg';
    if (netPnl > 0 && grossRoiPct >= feeMeta.suggestMinTpRoi) {
      label = '已達淨賺區';
      cls = 'hub-pnl-pos';
    } else if (netPnl > 0) {
      label = '微賺（過回本線）';
      cls = 'hub-pnl-pos';
    } else if (grossPnl > 0 && netPnl <= 0) {
      label = '帳面賺但扣費虧';
      cls = 'hub-pnl-neg';
    }
    return { netPnl, netRoiPct, label, cls };
  }

  async function selectGameLeverage(leverage) {
    const levText = `${leverage}x`;
    const levContainer = document.getElementById('exLevChips') || document;
    const levBtn = findClickableByText(t => t.toLowerCase() === levText, levContainer);
    if (levBtn) {
      exClickSafe(levBtn);
      await humanDelay(200, 360);
      return true;
    }

    // 75x 等非快捷晶片倍率：嘗試透過 #exLevEdit（✎）自訂輸入
    const editBtn = document.getElementById('exLevEdit') ||
      findClickableByText(t => t === '✎' || t === '✏' || t === '自訂', levContainer.parentElement || document);
    if (!editBtn) {
      addLog(`未在 #exLevChips 找到 ${levText}，且找不到 #exLevEdit，請手動調整槓桿為 ${levText}。`);
      return false;
    }

    const excludeIds = new Set(['exMargin', 'exTrigger', 'exTp', 'exSl', 'exTpRoi', 'exSlRoi']);
    const beforeInputs = new Set(Array.from(document.querySelectorAll('input')).filter(el => !inPanel(el) && isVisible(el)));

    addLog(`遊戲無預設 ${levText} 晶片，嘗試點擊 #exLevEdit（✎）輸入 ${leverage}…`);
    exClickSafe(editBtn);

    const customInp = await waitFor(() => {
      const cands = Array.from(document.querySelectorAll('input'))
        .filter(el => !inPanel(el) && isVisible(el) && !excludeIds.has(el.id) && !beforeInputs.has(el));
      if (cands.length) return cands[cands.length - 1];
      const byId = document.getElementById('exLevInput') || document.getElementById('exLevCustom');
      return (byId && isVisible(byId)) ? byId : null;
    }, 900);

    if (customInp) {
      setInputValue(customInp, String(leverage));
      await humanDelay(160, 280);
      try {
        customInp.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      } catch (_) { /* ignore */ }
      const box = customInp.closest('[role="dialog"], dialog, form, div') || document;
      const okBtn = findClickableByText(t => /^(確認|確定|套用|完成|OK)$/i.test(t), box);
      if (okBtn) {
        exClickSafe(okBtn);
        await humanDelay(200, 340);
      }
      addLog(`已嘗試將自訂槓桿設為 ${levText}，送出前請核對遊戲畫面倍率。`);
      return true;
    }

    addLog(`已觸發 #exLevEdit（若為原生提示框，請輸入 ${leverage} 並按確定；送出前請核對倍率）。`);
    return false;
  }

  function calcPositionStats(pos, currentPrice) {
    if (!pos) return { roiPct: 0, pnl: 0 };
    if (!pos.simulated && pos.pnl != null && pos.roiPct != null && (!currentPrice || pos.symbol !== state.ex.symbol)) {
      return { roiPct: pos.roiPct, pnl: pos.pnl };
    }
    if (!currentPrice || !pos.entryPrice) {
      return { roiPct: pos.roiPct || 0, pnl: pos.pnl || 0 };
    }
    const priceDiffRatio = pos.side === 'long'
      ? (currentPrice - pos.entryPrice) / pos.entryPrice
      : (pos.entryPrice - currentPrice) / pos.entryPrice;
    const roiPct = priceDiffRatio * pos.leverage * 100;
    const pnl = Math.round(pos.margin * (roiPct / 100));
    return { roiPct, pnl };
  }

  function calcMA(arr, n) {
    if (!arr || arr.length < n || n <= 0) return null;
    let sum = 0;
    for (let i = arr.length - n; i < arr.length; i++) sum += arr[i];
    return sum / n;
  }

  async function waitAndClickCloseConfirm(isCloseAll) {
    const findConfirm = () => {
      if (isCloseAll) {
        const direct = document.getElementById('exCloseAllConfirm');
        if (direct && isVisible(direct)) return direct;
        return findClickableByText(t => /^確認全部平倉$|^確認全平$|^確認.*平倉$/.test(t));
      }
      // 單筆平倉確認鈕：優先抓非 exCloseAllConfirm 的確認平倉按鈕
      const idCand = document.querySelector('[id^="exClose"][id$="Confirm"]:not(#exCloseAllConfirm), [id*="CloseConfirm"]:not(#exCloseAllConfirm)');
      if (idCand && !inPanel(idCand) && isVisible(idCand)) return idCand;
      return findClickableByText((t, el) => {
        if (el.id === 'exCloseAllConfirm') return false;
        return /^確認.*平倉$/.test(t) || /^(確認|確定)$/.test(t);
      });
    };

    const confirmBtn = await waitFor(findConfirm, 2600);
    if (!confirmBtn) return false;
    await humanDelay(200, 380);
    exClickSafe(confirmBtn);
    addLog(`已自動點擊確認視窗「${norm(confirmBtn.textContent)}」`);
    await humanDelay(500, 900);
    return true;
  }

  async function executeRealOpen(side, margin, leverage, opts = {}) {
    if (!isOnExchangePage()) throw new Error('未在交易所主畫面，無法下單');
    readExchangeSnapshot();

    const targetSym = state.ex.symbol;
    const beforeAvail = state.ex.balance;
    const beforePosCount = state.ex.realPosCount;
    const beforePos = state.ex.realPositions.find(p => p.symbol === targetSym);
    const beforeMargin = beforePos ? beforePos.margin : 0;

    // 1. 切換 開多 / 開空（避開 #exGo 底部送單鈕）
    const dirLabel = side === 'long' ? '開多' : '開空';
    const dirTab = findClickableByText((t, el) => t === dirLabel && el.id !== 'exGo');
    if (!dirTab) throw new Error(`找不到「${dirLabel}」切換鈕`);
    exClickSafe(dirTab);
    await humanDelay(300, 500);

    // 2. 確保在「市價」模式
    const marketTab = findClickableByText(t => t === '市價');
    if (marketTab) {
      exClickSafe(marketTab);
      await humanDelay(220, 400);
    }

    // 3. 選擇槓桿（快捷晶片優先，75x 等非晶片倍率自動走 #exLevEdit）
    await selectGameLeverage(leverage);

    // 4. 填入本金輸入框（直連 #exMargin，最低 10,000 楓幣）
    const marginInput = document.getElementById('exMargin');
    if (!marginInput) throw new Error('找不到「本金」輸入框 (#exMargin)');
    const safeMargin = Math.max(10000, Math.floor(margin));
    setInputValue(marginInput, safeMargin);
    await humanDelay(280, 480);

    // 4.5 同步帶入交易所原生止盈／止損 ROI（支援 opts 覆寫，讓賭狗單不影響一般策略）
    const effSync = opts.syncNativeTpSl != null ? !!opts.syncNativeTpSl : !!settings.ex.syncNativeTpSl;
    const effTp = opts.tpPct != null ? Number(opts.tpPct) : Number(settings.ex.tpPct || 0);
    const effSl = opts.slPct != null ? Number(opts.slPct) : Number(settings.ex.slPct || 0);
    let tpRoiEl = document.getElementById('exTpRoi');
    let slRoiEl = document.getElementById('exSlRoi');
    const needNative = effSync && (effTp > 0 || effSl > 0);
    if (needNative && (!tpRoiEl || !isVisible(tpRoiEl))) {
      const toggleBtn = document.getElementById('exTpslToggle');
      if (toggleBtn) {
        exClickSafe(toggleBtn);
        await humanDelay(250, 420);
        tpRoiEl = document.getElementById('exTpRoi');
        slRoiEl = document.getElementById('exSlRoi');
      }
    }
    const tpPriceEl = document.getElementById('exTp');
    const slPriceEl = document.getElementById('exSl');
    if (tpPriceEl && tpPriceEl.value) setInputValue(tpPriceEl, '');
    if (slPriceEl && slPriceEl.value) setInputValue(slPriceEl, '');

    if (effSync) {
      if (tpRoiEl) setInputValue(tpRoiEl, effTp > 0 ? String(effTp) : '');
      if (slRoiEl) setInputValue(slRoiEl, effSl > 0 ? String(-Math.abs(effSl)) : '');
      if (effTp > 0 || effSl > 0) {
        addLog(`已寫入交易所原生風控：止盈 ${effTp > 0 ? `+${effTp}%` : '關'} / 止損 ${effSl > 0 ? `-${Math.abs(effSl)}%` : '關（爆倉止損）'}`);
      }
    } else {
      if (tpRoiEl && tpRoiEl.value) setInputValue(tpRoiEl, '');
      if (slRoiEl && slRoiEl.value) setInputValue(slRoiEl, '');
    }
    await humanDelay(300, 500);

    // 5. 直連底部下單主按鈕 #exGo，同時支援「開多／看漲」「加倉多單」與「開空／看跌」「加倉空單」
    const goBtn = document.getElementById('exGo');
    if (!goBtn || !isVisible(goBtn)) {
      throw new Error('找不到下單主按鈕 (#exGo)');
    }
    const expectedRe = side === 'long' ? /開多|加倉多|多單|看漲/ : /開空|加倉空|空單|看跌/;
    const oppositeRe = side === 'long' ? /開空|加倉空|空單|看跌/ : /開多|加倉多|多單|看漲/;

    await waitFor(() => expectedRe.test(norm(goBtn.textContent)), 1200);
    const goText = norm(goBtn.textContent);
    if (!expectedRe.test(goText)) {
      if (oppositeRe.test(goText)) {
        throw new Error(`該幣種已有反向持倉（按鈕顯示「${goText}」），交易所不支援同幣雙向開倉，請先平倉再反手`);
      }
      throw new Error(`方向保護攔截：預計${dirLabel}，但 #exGo 顯示「${goText}」`);
    }

    const isAdd = /加倉/.test(goText);
    exClickSafe(goBtn);
    await humanDelay(450, 750);

    // 6. 若彈出二次確認視窗，自動確認
    const confirmBtn = await waitFor(
      () => findClickableByText(t => /^(確認開倉|確認加倉|確認下單|確認|確定)$/.test(t)),
      1200
    );
    if (confirmBtn) {
      exClickSafe(confirmBtn);
      await humanDelay(500, 850);
    }

    // 7. 實盤成交驗證：等待餘額減少、持倉數增加或同幣種保證金增加，杜絕幽靈持倉
    const filled = await waitFor(() => {
      readExchangeSnapshot();
      const curPos = state.ex.realPositions.find(p => p.symbol === targetSym);
      const curMargin = curPos ? curPos.margin : 0;
      if (state.ex.realPosCount > beforePosCount) return true;
      if (curMargin > beforeMargin) return true;
      if (beforeAvail != null && state.ex.balance != null && state.ex.balance < beforeAvail) return true;
      return null;
    }, 4000);

    readExchangeSnapshot();
    if (!filled) {
      throw new Error('送出後未偵測到餘額或持倉變動（可能點擊過快、已達上限或被交易所拒絕，請確認畫面狀態）');
    }
    return { isAdd, symbol: targetSym };
  }

  function findSymbolCloseButton(targetSymbol) {
    const baseTicker = String(targetSymbol || '').replace(/USDT$/i, '');
    const allCloseBtns = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '平倉');

    if (!allCloseBtns.length) return null;

    if (baseTicker) {
      const symRe = new RegExp(`\\b${baseTicker}(?:USDT)?\\b`, 'i');
      const matched = allCloseBtns.filter(btn => {
        let cur = btn.parentElement;
        for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
          const txt = norm(cur.textContent || '');
          if (txt.length <= 360 && symRe.test(txt)) return true;
          cur = cur.parentElement;
        }
        return false;
      });
      if (matched.length) {
        matched.sort((a, b) => Math.abs(a.getBoundingClientRect().top - 550) - Math.abs(b.getBoundingClientRect().top - 550));
        return matched[0];
      }
    }

    if ((state.ex.realPosCount || 0) <= 1) {
      return allCloseBtns[0];
    }
    return null;
  }

  async function executeRealClose(targetSymbol) {
    if (!isOnExchangePage()) throw new Error('未在交易所主畫面，無法平倉');
    readExchangeSnapshot();
    const beforePosCount = state.ex.realPosCount;

    let openedDrawer = false;
    let closeBtn = findSymbolCloseButton(targetSymbol);

    // 若畫面上尚未找到對應幣種的平倉鈕，展開底部 #exOrdersBtn 訂單抽屜尋找
    if (!closeBtn) {
      const orderBtn = document.getElementById('exOrdersBtn') || findClickableByText(t => t.includes('訂單') && t.length <= 10);
      if (orderBtn) {
        exClickSafe(orderBtn);
        openedDrawer = true;
        await humanDelay(450, 800);
        const drwForClose = findOrdersDrawer();
        const posTab = findClickableByText(t => /^持倉\s*\d*$/.test(t), drwForClose || document);
        if (posTab) {
          exClickSafe(posTab);
          await humanDelay(250, 450);
        }
        closeBtn = await waitFor(() => findSymbolCloseButton(targetSymbol), 3000);
      }
    }

    let usedCloseAll = false;
    if (!closeBtn && (state.ex.realPosCount || 0) <= 1) {
      const closeAllBtn = document.getElementById('exCloseAll');
      if (closeAllBtn && isVisible(closeAllBtn)) {
        closeBtn = closeAllBtn;
        usedCloseAll = true;
      }
    }

    if (!closeBtn) {
      throw new Error(`找不到 ${targetSymbol || '目標幣種'} 的單筆「平倉」按鈕（為保護其他幣種持倉，拒絕執行一鍵全平）`);
    }

    exClickSafe(closeBtn);
    await humanDelay(300, 550);

    // 自動點擊彈出的平倉確認視窗（含 #exCloseAllConfirm 或單筆確認平倉按鈕）
    await waitAndClickCloseConfirm(usedCloseAll);

    // 等待持倉數量減少或目標幣種消失
    await waitFor(() => {
      readExchangeSnapshot();
      if (state.ex.realPosCount < beforePosCount) return true;
      if (targetSymbol && !state.ex.realPositions.some(p => p.symbol === targetSymbol)) return true;
      return null;
    }, 3500);

    if (openedDrawer) {
      const drawerClose = findOrdersDrawerCloseBtn(findOrdersDrawer());
      if (drawerClose) {
        try { exClickSafe(drawerClose); } catch (_) { /* ignore */ }
      }
    }
    readExchangeSnapshot();
  }

  async function executeRealCloseAllManual() {
    if (state.ex.busy) return;
    if (!isOnExchangePage()) {
      setStatus('未在交易所畫面');
      return;
    }
    if (!window.confirm('【一鍵全平確認】確定要平掉交易所「全部幣種」的所有持倉嗎？')) return;

    const btn = document.getElementById('exCloseAll') || findClickableByText(t => t === '一鍵全平');
    if (!btn) {
      addLog('找不到 #exCloseAll（一鍵全平）按鈕。');
      return;
    }

    state.ex.busy = true;
    renderExchangeDash();
    try {
      readExchangeSnapshot();
      const snapshotPositions = state.ex.realPositions.slice();

      exClickSafe(btn);
      await humanDelay(300, 500);

      // 自動點擊底部確認視窗的「確認全部平倉」(#exCloseAllConfirm)
      const confirmed = await waitAndClickCloseConfirm(true);
      if (!confirmed) {
        addLog('未偵測到「確認全部平倉」(#exCloseAllConfirm) 彈窗，繼續檢查持倉狀態…');
      }

      const cleared = await waitFor(() => {
        readExchangeSnapshot();
        return state.ex.realPosCount === 0 ? true : null;
      }, 4000);

      readExchangeSnapshot();
      if (cleared || state.ex.realPosCount === 0) {
        snapshotPositions.forEach(p => {
          const meta = state.ex.botMeta[p.symbol] || {};
          const exitPx = p.symbol === state.ex.symbol ? (state.ex.price || p.entryPrice) : p.entryPrice;
          state.ex.history.unshift(buildHistoryRecord(
            { ...p, openedAt: meta.openedAt || Date.now() },
            exitPx, p.pnl != null ? p.pnl : 0, p.roiPct != null ? p.roiPct : 0,
            '手動一鍵全平', false, meta.tag || ''
          ));
        });
        state.ex.botMeta = {};
        if (state.ex.history.length > 200) state.ex.history.length = 200;
        saveExHistory();
        saveExMeta();
        addLog('已自動確認並完成交易所「一鍵全平」。');
        setStatus('已完成一鍵全平（持倉歸零）');
      } else {
        addLog(`已送出一鍵全平，但畫面尚顯示 ${state.ex.realPosCount} 筆持倉，請確認。`);
        setStatus(`一鍵全平待確認（剩 ${state.ex.realPosCount} 筆）`);
      }
      renderExchangeLive();
    } catch (err) {
      addLog(`一鍵全平失敗：${err.message}`);
      setStatus(`一鍵全平失敗：${err.message}`);
    } finally {
      state.ex.busy = false;
      renderExchangeDash();
    }
  }

  async function openExPosition(side, reason, isManual = false, opts = {}) {
    const ex = state.ex;
    const cfg = settings.ex;
    if (ex.busy) return false;
    readExchangeSnapshot();
    if (!ex.price) { addLog('尚未讀到現價，取消下單。'); return false; }
    const sym = opts.symbol || ex.symbol || 'ETHUSDT';
    const effLev = opts.leverage != null ? Number(opts.leverage) : Number(cfg.leverage);
    const margin = opts.margin != null ? Math.max(10000, Math.floor(opts.margin)) : calcOrderMargin();
    if (!cfg.dryRun && ex.balance != null && margin > ex.balance) {
      addLog(`可用餘額不足（需 ${formatNumber(margin)}，可用 ${formatNumber(ex.balance)}），略過下單。`);
      setStatus('可用餘額不足');
      return false;
    }

    ex.busy = true;
    renderExchangeDash();
    if (state.page === 'ex_degen') renderExchangeDegen();
    try {
      let actionWord = side === 'long' ? '開多' : '開空';
      if (!cfg.dryRun) {
        const res = await executeRealOpen(side, margin, effLev, opts);
        if (res.isAdd) actionWord = side === 'long' ? '加倉多單' : '加倉空單';
        const livePos = ex.realPositions.find(p => p.symbol === sym);
        const prevMeta = ex.botMeta[sym];
        ex.botMeta[sym] = {
          openedAt: prevMeta?.openedAt || Date.now(),
          peakRoi: res.isAdd ? (prevMeta?.peakRoi || 0) : 0,
          side,
          leverage: livePos?.leverage || effLev,
          entryPrice: livePos?.entryPrice || ex.price,
          margin: livePos?.margin || margin,
          tag: normalizeTradeTag(opts.tag || (res.isAdd ? prevMeta?.tag : ''))
        };
        saveExMeta();
      } else {
        // 模擬盤支援同向加倉（加權平均開倉價）
        const existing = ex.simPositions[sym];
        if (existing && existing.side === side) {
          const totalMargin = existing.margin + margin;
          const avgEntry = ((existing.entryPrice * existing.margin) + (ex.price * margin)) / totalMargin;
          existing.margin = totalMargin;
          existing.entryPrice = Number(avgEntry.toFixed(4));
          existing.leverage = effLev;
          if (opts.tag) existing.tag = normalizeTradeTag(opts.tag);
          actionWord = side === 'long' ? '加倉多單' : '加倉空單';
        } else {
          ex.simPositions[sym] = {
            side,
            symbol: sym,
            entryPrice: ex.price,
            margin,
            leverage: effLev,
            openedAt: Date.now(),
            peakRoi: 0,
            tag: normalizeTradeTag(opts.tag || ''),
            simulated: true
          };
        }
        saveExMeta();
      }
      ex.lastTradeAt = Date.now();
      const modeTag = (cfg.dryRun ? '[模擬]' : '[實盤]') + (opts.tag ? `[${opts.tag}]` : '');
      addLog(`${modeTag} ${actionWord} ${sym} @ ${ex.price}（${effLev}x，本次本金 ${formatNumber(margin)}）｜原因：${reason}`);
      setStatus(`${modeTag} 已${actionWord} ${sym} @ ${ex.price}`);
      renderExchangeLive();
      return true;
    } catch (err) {
      addLog(`實盤下單未完成：${err.message}`);
      if (!isManual && ex.running) {
        addLog('自動交易中遇到下單異常，已自動暫停交易保護資金。');
        stopExBot();
      }
      setStatus(`下單失敗：${err.message}`);
      return false;
    } finally {
      ex.busy = false;
      renderExchangeLive();
    }
  }

  async function closeExPosition(reason, targetSymbol = null, isManual = false) {
    const ex = state.ex;
    if (ex.busy) return false;
    const sym = targetSymbol || ex.symbol;
    const pos = settings.ex.dryRun
      ? ex.simPositions[sym]
      : (ex.realPositions.find(p => p.symbol === sym) || null);
    if (!pos) return false;

    const exitPrice = sym === ex.symbol ? (ex.price || pos.entryPrice) : pos.entryPrice;
    const statsBefore = calcPositionStats(pos, exitPrice);

    ex.busy = true;
    renderExchangeDash();
    try {
      const posTag = pos.tag || ex.botMeta[sym]?.tag || '';
      if (!settings.ex.dryRun) {
        await executeRealClose(sym);
        delete ex.botMeta[sym];
      } else {
        delete ex.simPositions[sym];
      }
      const isSim = settings.ex.dryRun;
      const record = buildHistoryRecord(
        { ...pos, symbol: sym }, exitPrice, statsBefore.pnl, statsBefore.roiPct, reason, isSim, posTag
      );
      ex.history.unshift(record);
      if (ex.history.length > 200) ex.history.pop();
      saveExHistory();
      saveExMeta();
      ex.lastTradeAt = Date.now();

      const modeTag = settings.ex.dryRun ? '[模擬]' : '[實盤]';
      const pnlTxt = `${record.pnl >= 0 ? '+' : ''}${formatNumber(record.pnl)}（${record.roiPct >= 0 ? '+' : ''}${record.roiPct}%）`;
      addLog(`${modeTag} 平倉 ${sym} @ ${exitPrice}｜損益 ${pnlTxt}｜原因：${reason}`);
      setStatus(`${modeTag} 已平倉 ${sym}｜${pnlTxt}`);
      renderExchangeLive();
      return true;
    } catch (err) {
      addLog(`實盤平倉失敗：${err.message}`);
      if (!isManual && ex.running) stopExBot();
      setStatus(`平倉失敗：${err.message}`);
      return false;
    } finally {
      ex.busy = false;
      renderExchangeLive();
    }
  }

  async function evaluateExchangeTick() {
    const ex = state.ex;
    const cfg = settings.ex;
    if (!ex.running || ex.busy) return;

    if (isDepositModalOpen()) {
      const btn = findClickableByText(t => t === '直接進入');
      if (btn) { try { exClickSafe(btn); } catch (_) { /* ignore */ } }
      return;
    }

    readExchangeSnapshot();
    if (!ex.inExchange || !ex.price) {
      setStatus('未偵測到交易所行情，請保持在交易所畫面');
      renderExchangeLive();
      return;
    }

    const sym = ex.symbol;
    const price = ex.price;
    ex.priceHistory.push(price);
    if (ex.priceHistory.length > 300) ex.priceHistory.shift();

    // 每日最大虧損熔斷檢查（嚴格區分實盤／模擬，避免模擬測試誤觸實盤熔斷）
    const breakerMode = cfg.dryRun ? 'sim' : 'real';
    const curDailyPnl = exDailyPnl(breakerMode);
    if (cfg.maxDailyLoss > 0 && curDailyPnl <= -cfg.maxDailyLoss) {
      addLog(`觸發${cfg.dryRun ? '模擬' : '實盤'}單日最大虧損熔斷（本日 ${formatNumber(curDailyPnl)} 楓幣），已自動停止。`);
      if (getActivePosition(sym)) await closeExPosition('單日虧損熔斷', sym);
      stopExBot();
      setStatus('已觸發單日虧損熔斷並停止');
      return;
    }

    // 實盤模式：偵測原本追蹤的幣種是否已被原生止盈止損或外部手動平倉
    if (!cfg.dryRun && ex.botMeta[sym]) {
      const stillExists = ex.realPositions.some(p => p.symbol === sym);
      if (!stillExists && (Date.now() - (ex.botMeta[sym].openedAt || 0)) > 5000) {
        const meta = ex.botMeta[sym];
        const { roiPct, pnl } = calcPositionStats(meta, price);
        const rec = buildHistoryRecord(
          { ...meta, symbol: sym }, price, pnl, roiPct,
          '原生止盈止損／外部已平倉', false, meta.tag || ''
        );
        ex.history.unshift(rec);
        if (ex.history.length > 200) ex.history.pop();
        saveExHistory();
        delete ex.botMeta[sym];
        saveExMeta();
        ex.lastTradeAt = Date.now();
        addLog(`[實盤] 偵測到 ${sym} 持倉已平倉，自動結算（估淨 ${rec.pnl >= 0 ? '+' : ''}${formatNumber(rec.pnl)}，含估費 ~${formatNumber(rec.fee)}）。`);
        setStatus(`${sym} 已由原生風控平倉，恢復空手監控`);
        renderExchangeLive();
        return;
      }
    }

    const pos = getActivePosition(sym);

    // 1. 若目前幣種有持倉：檢查止盈 / 止損 / 移動止盈
    if (pos) {
      const { roiPct } = calcPositionStats(pos, price);
      if (cfg.dryRun) {
        if (roiPct > pos.peakRoi) pos.peakRoi = roiPct;
      } else {
        if (!ex.botMeta[sym]) ex.botMeta[sym] = { openedAt: Date.now(), peakRoi: roiPct, side: pos.side, leverage: pos.leverage, entryPrice: pos.entryPrice, margin: pos.margin };
        if (roiPct > (ex.botMeta[sym].peakRoi || 0)) ex.botMeta[sym].peakRoi = roiPct;
      }
      const peakRoi = cfg.dryRun ? pos.peakRoi : (ex.botMeta[sym]?.peakRoi || roiPct);

      if (cfg.tpPct > 0 && roiPct >= cfg.tpPct && cfg.trailingPct <= 0) {
        await closeExPosition(`觸及止盈 +${cfg.tpPct}%`, sym);
        return;
      }
      if (cfg.slPct > 0 && roiPct <= -cfg.slPct) {
        await closeExPosition(`觸及止損 -${cfg.slPct}%`, sym);
        return;
      }
      if (cfg.trailingPct > 0) {
        const activateAt = cfg.tpPct > 0 ? cfg.tpPct : cfg.trailingPct;
        if (peakRoi >= activateAt && (peakRoi - roiPct) >= cfg.trailingPct) {
          await closeExPosition(`移動止盈（峰值 +${peakRoi.toFixed(1)}% 回撤 ${cfg.trailingPct}%）`, sym);
          return;
        }
      }
    }

    const inCooldown = (Date.now() - ex.lastTradeAt) < (cfg.cooldownSec * 1000);
    const allowLong = cfg.directionMode !== 'short';
    const allowShort = cfg.directionMode !== 'long';

    // 手續費防呆：自動交易時若 TP ≤ 回本門檻則禁止開新倉，避免反覆送手續費
    const autoFm = calcFeeMeta(calcOrderMargin(), cfg.leverage, cfg.tpPct, cfg.slPct);
    const feeBlocked = !!(cfg.feeGuard && autoFm.tpBelowFee);

    // 2. 依策略評估目前幣種進出場訊號
    if (cfg.strategy === 'price') {
      if (!pos && !inCooldown && !feeBlocked) {
        if (allowLong && cfg.longTrigger > 0 && price <= cfg.longTrigger) {
          await openExPosition('long', `現價 ${price} ≤ 觸發做多價 ${cfg.longTrigger}`);
        } else if (allowShort && cfg.shortTrigger > 0 && price >= cfg.shortTrigger) {
          await openExPosition('short', `現價 ${price} ≥ 觸發做空價 ${cfg.shortTrigger}`);
        }
      } else if (!pos && feeBlocked) {
        setStatus(`手續費防呆攔截：止盈 +${cfg.tpPct}% ≤ 回本 +${autoFm.breakEvenRoi}%`);
      }
    } else if (cfg.strategy === 'ma') {
      let shortMa = null;
      let longMa = null;
      let maLabelPrefix = `MA`;
      if (cfg.maSource === 'kline') {
        const tf = cfg.maTf || '5m';
        const cacheKey = `${sym}_${tf}`;
        const cached = ex.maCache[cacheKey];
        const needFetch = !cached || (Date.now() - cached.fetchedAt > 20000);
        if (needFetch) {
          try {
            const needBars = Math.max(40, cfg.maLong + 8);
            const kRes = await fetchPublicKlines(sym, tf, needBars);
            const closedCloses = kRes.candles.slice(0, -1).map(c => c.close);
            const sVal = calcMA(closedCloses, cfg.maShort);
            const lVal = calcMA(closedCloses, cfg.maLong);
            ex.maCache[cacheKey] = {
              fetchedAt: Date.now(),
              closes: closedCloses,
              lastShort: sVal,
              lastLong: lVal,
              source: kRes.source
            };
          } catch (err) {
            if (!cached) addLog(`MA 真 K 線 (${tf}) 讀取失敗：${err.message}，暫以快取/即時價代替。`);
          }
        }
        const useCache = ex.maCache[cacheKey];
        if (useCache && useCache.lastShort != null && useCache.lastLong != null) {
          shortMa = useCache.lastShort;
          longMa = useCache.lastLong;
          maLabelPrefix = `${tf} MA`;
        }
      }
      if (shortMa == null || longMa == null) {
        shortMa = calcMA(ex.priceHistory, cfg.maShort);
        longMa = calcMA(ex.priceHistory, cfg.maLong);
      }

      if (shortMa != null && longMa != null) {
        const rel = shortMa > longMa ? 'above' : shortMa < longMa ? 'below' : ex.lastMaRelation;
        const prev = ex.lastMaRelation;
        ex.lastMaRelation = rel;

        if (prev && rel && prev !== rel && !inCooldown) {
          if (rel === 'above') {
            if (pos && pos.side === 'short') await closeExPosition(`${maLabelPrefix} 黃金交叉反轉平空`, sym);
            if (!getActivePosition(sym) && allowLong) {
              if (feeBlocked) {
                addLog(`手續費防呆攔截開多：止盈 +${cfg.tpPct}% ≤ 回本門檻 +${autoFm.breakEvenRoi}%。`);
              } else {
                await openExPosition('long', `${maLabelPrefix}${cfg.maShort}(${shortMa.toFixed(2)}) 上穿 ${cfg.maLong}(${longMa.toFixed(2)})`);
              }
            }
          } else if (rel === 'below') {
            if (pos && pos.side === 'long') await closeExPosition(`${maLabelPrefix} 死亡交叉反轉平多`, sym);
            if (!getActivePosition(sym) && allowShort) {
              if (feeBlocked) {
                addLog(`手續費防呆攔截開空：止盈 +${cfg.tpPct}% ≤ 回本門檻 +${autoFm.breakEvenRoi}%。`);
              } else {
                await openExPosition('short', `${maLabelPrefix}${cfg.maShort}(${shortMa.toFixed(2)}) 下穿 ${cfg.maLong}(${longMa.toFixed(2)})`);
              }
            }
          }
        }
      }
    } else if (cfg.strategy === 'grid') {
      if (cfg.gridHigh > cfg.gridLow && cfg.gridLow > 0 && cfg.gridCount >= 2) {
        const step = (cfg.gridHigh - cfg.gridLow) / cfg.gridCount;
        const gridIdx = Math.max(0, Math.min(cfg.gridCount, Math.floor((price - cfg.gridLow) / step)));
        const prevIdx = ex.lastGridIdx;
        ex.lastGridIdx = gridIdx;

        if (prevIdx != null && gridIdx !== prevIdx && !inCooldown) {
          if (gridIdx < prevIdx) {
            if (pos && pos.side === 'short') await closeExPosition(`網格下穿至第 ${gridIdx} 格平空`, sym);
            if (!getActivePosition(sym) && allowLong) {
              if (!feeBlocked) await openExPosition('long', `網格下穿至第 ${gridIdx} 格低接開多`);
            }
          } else if (gridIdx > prevIdx) {
            if (pos && pos.side === 'long') await closeExPosition(`網格上穿至第 ${gridIdx} 格平多`, sym);
            if (!getActivePosition(sym) && allowShort) {
              if (!feeBlocked) await openExPosition('short', `網格上穿至第 ${gridIdx} 格高空`);
            }
          }
        }
      }
    }

    renderExchangeLive();
  }

  function startExQuoteTicker() {
    if (state.ex.quoteTimer) return;
    state.ex.quoteTimer = setInterval(() => {
      if (settings.minimized || settings.activeModule !== 'exchange') return;
      if (state.drawer || state.ex.busy || state.ex.entering || state.ex.running) return;
      if (state.page !== 'ex_dash') return;
      const active = document.activeElement;
      if (active && inPanel(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)) return;

      const prevSym = state.ex.symbol;
      const prevSig = state.ex.realPositions.map(p => `${p.symbol}:${p.side}:${p.margin}`).join('|');
      const prevInEx = state.ex.inExchange;

      readExchangeSnapshot();
      const drawerChanged = passiveReadOpenOrdersDrawer();

      const nextSig = state.ex.realPositions.map(p => `${p.symbol}:${p.side}:${p.margin}`).join('|');
      if (drawerChanged || prevInEx !== state.ex.inExchange || prevSym !== state.ex.symbol || prevSig !== nextSig) {
        renderExchangeDash();
        if (drawerChanged) renderExchangeHistory();
        renderNav();
        return;
      }

      // 輕量原地更新現價、漲跌幅、餘額與未實現損益（每 2.5 秒平滑刷新，不重建按鈕避免誤觸）
      const dash = dom.views?.ex_dash;
      if (!dash) return;
      const priceEl = dash.querySelector('[data-ex-live="price"]');
      if (priceEl) priceEl.textContent = state.ex.price != null ? formatNumber(state.ex.price) : '—';
      const chgEl = dash.querySelector('[data-ex-live="change"]');
      if (chgEl) {
        chgEl.textContent = state.ex.changeText || '';
        chgEl.style.color = /[▲+]/.test(state.ex.changeText) ? 'var(--success)'
          : /[▼−-]/.test(state.ex.changeText) ? 'var(--danger)' : 'var(--muted)';
      }
      const balEl = dash.querySelector('[data-ex-live="balance"]');
      if (balEl) balEl.textContent = state.ex.balance != null ? formatCompactPrice(state.ex.balance) : '—';
      const timeEl = dash.querySelector('[data-ex-live="updated"]');
      if (timeEl && state.ex.lastUpdatedAt) {
        timeEl.textContent = `即時 ${new Date(state.ex.lastUpdatedAt).toLocaleTimeString('zh-TW', { hour12: false })}`;
      }
      const sumEl = dash.querySelector('[data-ex-live="possum"]');
      if (sumEl) {
        sumEl.innerHTML = state.ex.realPosSum
          ? `交易所即時：<strong>${escapeHtml(state.ex.realPosSum)}</strong>`
          : '';
        sumEl.style.color = state.ex.realPosSum.includes('+') ? 'var(--success)'
          : /[−-]/.test(state.ex.realPosSum) ? 'var(--danger)' : 'var(--muted)';
      }

      // 同步更新目前幣種持倉與全部真實持倉的浮動損益與扣費淨賺狀態
      const curPos = getActivePosition(state.ex.symbol);
      if (curPos && state.ex.price) {
        const st = calcPositionStats(curPos, state.ex.price);
        const fm = calcFeeMeta(curPos.margin, curPos.leverage);
        const fs = evalFeeStatus(st.pnl, st.roiPct, fm);
        const curPnlEl = dash.querySelector('[data-ex-live="cur-pnl"]');
        const curRoiEl = dash.querySelector('[data-ex-live="cur-roi"]');
        const curNetEl = dash.querySelector('[data-ex-live="cur-net"]');
        const curStatusEl = dash.querySelector('[data-ex-live="cur-fee-status"]');
        if (curPnlEl) {
          curPnlEl.textContent = `${st.pnl >= 0 ? '+' : ''}${formatNumber(st.pnl)}`;
          curPnlEl.className = st.pnl >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg';
        }
        if (curRoiEl) {
          curRoiEl.textContent = `${st.roiPct >= 0 ? '+' : ''}${st.roiPct.toFixed(2)}%`;
          curRoiEl.className = st.roiPct >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg';
        }
        if (curNetEl) {
          curNetEl.textContent = `${fs.netPnl >= 0 ? '+' : ''}${formatNumber(fs.netPnl)}（${fs.netRoiPct >= 0 ? '+' : ''}${fs.netRoiPct.toFixed(1)}%）`;
          curNetEl.className = fs.cls;
        }
        if (curStatusEl) {
          curStatusEl.textContent = fs.label;
          curStatusEl.className = `hub-tag ${fs.netPnl > 0 ? (st.roiPct >= fm.suggestMinTpRoi ? 'exact' : 'near') : 'none'}`;
        }
      }
      state.ex.realPositions.forEach(rp => {
        const rpEl = dash.querySelector(`[data-ex-live-rp="${rp.symbol}"]`);
        if (rpEl) {
          rpEl.textContent = `${rp.pnlText || ''} ${rp.roiText || ''}`.trim();
          rpEl.className = rp.pnl != null ? (rp.pnl >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg') : '';
        }
        const rpNetEl = dash.querySelector(`[data-ex-live-rp-net="${rp.symbol}"]`);
        if (rpNetEl && rp.pnl != null && rp.roiPct != null) {
          const rfm = calcFeeMeta(rp.margin, rp.leverage);
          const rfs = evalFeeStatus(rp.pnl, rp.roiPct, rfm);
          rpNetEl.textContent = `扣費淨 ${rfs.netPnl >= 0 ? '+' : ''}${formatCompactPrice(rfs.netPnl)}（${rfs.label}・回本+${rfm.breakEvenRoi}%）`;
          rpNetEl.className = rfs.cls;
        }
      });
    }, 2500);
  }

  async function startExBot() {
    if (state.ex.running) return;
    const cfg = settings.ex;
    const fmStart = calcFeeMeta(calcOrderMargin(), cfg.leverage, cfg.tpPct, cfg.slPct);
    if (cfg.feeGuard && fmStart.tpBelowFee) {
      const goAnyway = window.confirm(
        `⚠️ 手續費防呆提醒\n\n目前設定的止盈 +${cfg.tpPct}% 低於 ${cfg.leverage}x 回本門檻 +${fmStart.breakEvenRoi}%（平倉後扣費反而虧損！）。\n` +
        `建議將止盈調高至 ≥ +${fmStart.suggestMinTpRoi}% 後再啟動。\n\n確定仍要啟動（開倉訊號會被攔截）嗎？`
      );
      if (!goAnyway) return;
    }

    if (!cfg.dryRun) {
      const ok = window.confirm(
        `【實盤執行確認】\n\n目前為「實盤模式」，將實際點擊交易所介面的下單與平倉按鈕。\n` +
        `• 策略：${cfg.strategy === 'price' ? '目標價觸發' : cfg.strategy === 'ma' ? `均線 MA${cfg.maShort}/MA${cfg.maLong}` : '網格區間'}\n` +
        `• 槓桿：${cfg.leverage}x ｜ 本金：${cfg.marginMode === 'pct' ? `可用 ${cfg.marginPct}%` : `${formatNumber(cfg.marginFixed)} 楓幣`}\n` +
        `• 止盈 / 止損：+${cfg.tpPct}% / -${cfg.slPct}%\n\n確認啟動自動交易嗎？`
      );
      if (!ok) return;
    }

    if (!isOnExchangePage()) {
      const entered = await enterExchange();
      if (!entered) return;
    }

    state.ex.running = true;
    state.ex.lastMaRelation = null;
    state.ex.lastGridIdx = null;
    addLog(`已啟動交易所自動交易（${cfg.dryRun ? '模擬演練' : '實盤執行'}，每 ${cfg.pollSec} 秒監控）。`);
    setStatus(cfg.dryRun ? '模擬自動交易監控中…' : '實盤自動交易監控中…');
    updateFooterUI();
    renderModuleBar();
    renderExchangeLive();

    evaluateExchangeTick();
    state.ex.timer = setInterval(evaluateExchangeTick, Math.max(1000, cfg.pollSec * 1000));
  }

  function stopExBot() {
    if (state.ex.timer) {
      clearInterval(state.ex.timer);
      state.ex.timer = null;
    }
    const wasRunning = state.ex.running;
    state.ex.running = false;
    state.ex.busy = false;
    if (wasRunning) {
      addLog('已停止交易所自動交易。');
      setStatus('交易所自動交易已停止');
    }
    updateFooterUI();
    renderModuleBar();
    renderExchangeLive();
  }

  /* ==========================================================================
   * 9.6 交易所分析引擎（方案 A：三幣多週期量化建議＋資金配置；方案 B：Gemini AI A+B 綜合研判）
   * ========================================================================== */
  function calcEMA(values, period) {
    if (!values || values.length < period) return null;
    const k = 2 / (period + 1);
    let ema = 0;
    for (let i = 0; i < period; i++) ema += values[i];
    ema /= period;
    for (let i = period; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
    }
    return ema;
  }

  function calcEMASeries(values, period) {
    if (!values || values.length < period) return [];
    const k = 2 / (period + 1);
    let ema = 0;
    for (let i = 0; i < period; i++) ema += values[i];
    ema /= period;
    const out = [ema];
    for (let i = period; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
      out.push(ema);
    }
    return out;
  }

  function calcRSI(closes, period = 14) {
    if (!closes || closes.length <= period) return null;
    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= period; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;
    for (let i = period + 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      const g = diff > 0 ? diff : 0;
      const l = diff < 0 ? -diff : 0;
      avgGain = (avgGain * (period - 1) + g) / period;
      avgLoss = (avgLoss * (period - 1) + l) / period;
    }
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
  }

  function calcMACD(closes) {
    if (!closes || closes.length < 35) return null;
    const ema12 = calcEMASeries(closes, 12);
    const ema26 = calcEMASeries(closes, 26);
    const offset = ema12.length - ema26.length;
    const macdLine = [];
    for (let i = 0; i < ema26.length; i++) {
      macdLine.push(ema12[i + offset] - ema26[i]);
    }
    const signalSeries = calcEMASeries(macdLine, 9);
    if (signalSeries.length < 2) return null;
    const sOffset = macdLine.length - signalSeries.length;
    const lastIdx = signalSeries.length - 1;
    const histNow = macdLine[lastIdx + sOffset] - signalSeries[lastIdx];
    const histPrev = macdLine[lastIdx - 1 + sOffset] - signalSeries[lastIdx - 1];
    return {
      macd: macdLine[lastIdx + sOffset],
      signal: signalSeries[lastIdx],
      hist: histNow,
      histRising: histNow > histPrev
    };
  }

  function calcBollinger(closes, period = 20, mult = 2) {
    if (!closes || closes.length < period) return null;
    const slice = closes.slice(-period);
    const mean = slice.reduce((s, v) => s + v, 0) / period;
    const variance = slice.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / period;
    const sd = Math.sqrt(variance);
    const upper = mean + mult * sd;
    const lower = mean - mult * sd;
    const last = slice[slice.length - 1];
    const pctB = upper > lower ? (last - lower) / (upper - lower) : 0.5;
    return { upper, mid: mean, lower, pctB, widthPct: mean > 0 ? ((upper - lower) / mean) * 100 : 0 };
  }

  function calcATR(candles, period = 14) {
    if (!candles || candles.length <= period) return null;
    const trs = [];
    for (let i = 1; i < candles.length; i++) {
      const h = candles[i].high;
      const l = candles[i].low;
      const pc = candles[i - 1].close;
      trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    }
    let atr = trs.slice(0, period).reduce((s, v) => s + v, 0) / period;
    for (let i = period; i < trs.length; i++) {
      atr = (atr * (period - 1) + trs[i]) / period;
    }
    return atr;
  }


  /* ---- v3.0.5 體制辨識與多因子結構指標（純 OHLCV 運算，零額外 API 風險） ---- */
  function calcADX(candles, period = 14) {
    if (!Array.isArray(candles) || candles.length <= period * 2) return null;
    const plusDMs = [];
    const minusDMs = [];
    const trs = [];
    for (let i = 1; i < candles.length; i++) {
      const upMove = candles[i].high - candles[i - 1].high;
      const downMove = candles[i - 1].low - candles[i].low;
      plusDMs.push(upMove > downMove && upMove > 0 ? upMove : 0);
      minusDMs.push(downMove > upMove && downMove > 0 ? downMove : 0);
      trs.push(Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      ));
    }
    let trS = 0, pS = 0, mS = 0;
    for (let i = 0; i < period; i++) {
      trS += trs[i];
      pS += plusDMs[i];
      mS += minusDMs[i];
    }
    const dxs = [];
    let lastPlusDI = 0, lastMinusDI = 0;
    const pushDX = () => {
      if (trS <= 0) { dxs.push(0); return; }
      const pDI = (pS / trS) * 100;
      const mDI = (mS / trS) * 100;
      lastPlusDI = pDI;
      lastMinusDI = mDI;
      const denom = pDI + mDI;
      dxs.push(denom > 0 ? (Math.abs(pDI - mDI) / denom) * 100 : 0);
    };
    pushDX();
    for (let i = period; i < trs.length; i++) {
      trS = trS - trS / period + trs[i];
      pS = pS - pS / period + plusDMs[i];
      mS = mS - mS / period + minusDMs[i];
      pushDX();
    }
    if (dxs.length < period) return null;
    let adx = dxs.slice(0, period).reduce((s, v) => s + v, 0) / period;
    for (let i = period; i < dxs.length; i++) {
      adx = ((adx * (period - 1)) + dxs[i]) / period;
    }
    const regime = adx >= 25 ? 'trend' : adx < 20 ? 'range' : 'transition';
    const regimeLabel = regime === 'trend' ? '趨勢盤' : regime === 'range' ? '震盪盤' : '轉折整理';
    return {
      adx: Number(adx.toFixed(1)),
      plusDI: Number(lastPlusDI.toFixed(1)),
      minusDI: Number(lastMinusDI.toFixed(1)),
      regime,
      regimeLabel
    };
  }

  function calcOBVTrend(candles, lookback = 20) {
    if (!Array.isArray(candles) || candles.length < lookback + 2) {
      return { bias: 'flat', strength: 0, divergence: null };
    }
    const slice = candles.slice(-(lookback + 1));
    let obv = 0;
    const obvs = [0];
    let absVolSum = 0;
    for (let i = 1; i < slice.length; i++) {
      const v = slice[i].vol > 0 ? slice[i].vol : 1;
      if (slice[i].close > slice[i - 1].close) obv += v;
      else if (slice[i].close < slice[i - 1].close) obv -= v;
      obvs.push(obv);
      absVolSum += v;
    }
    const netObv = obvs[obvs.length - 1] - obvs[0];
    const normStr = absVolSum > 0 ? netObv / absVolSum : 0;
    const priceDiff = slice[slice.length - 1].close - slice[0].close;
    const bias = normStr > 0.14 ? 'up' : normStr < -0.14 ? 'down' : 'flat';
    let divergence = null;
    if (priceDiff > 0 && normStr < -0.18) divergence = 'bear';
    else if (priceDiff < 0 && normStr > 0.18) divergence = 'bull';
    return { bias, strength: Number(normStr.toFixed(2)), divergence };
  }

  function calcRsiDivergence(candles, lookback = 28) {
    if (!Array.isArray(candles) || candles.length < lookback + 16) return null;
    const closes = candles.map(c => c.close);
    const total = candles.length;
    const half = Math.floor(lookback / 2);
    const prevStart = total - lookback;
    const curStart = total - half;

    let prevLow = Infinity, prevLowIdx = -1, prevHigh = -Infinity, prevHighIdx = -1;
    let curLow = Infinity, curLowIdx = -1, curHigh = -Infinity, curHighIdx = -1;
    for (let i = prevStart; i < curStart; i++) {
      if (candles[i].low < prevLow) { prevLow = candles[i].low; prevLowIdx = i; }
      if (candles[i].high > prevHigh) { prevHigh = candles[i].high; prevHighIdx = i; }
    }
    for (let i = curStart; i < total; i++) {
      if (candles[i].low < curLow) { curLow = candles[i].low; curLowIdx = i; }
      if (candles[i].high > curHigh) { curHigh = candles[i].high; curHighIdx = i; }
    }
    const rsiAt = idx => (idx >= 15 ? calcRSI(closes.slice(0, idx + 1), 14) : null);
    const pLowRsi = rsiAt(prevLowIdx);
    const cLowRsi = rsiAt(curLowIdx);
    if (pLowRsi != null && cLowRsi != null && curLow < prevLow * 0.998 && cLowRsi >= pLowRsi + 3.5 && cLowRsi <= 50) {
      return 'bull';
    }
    const pHighRsi = rsiAt(prevHighIdx);
    const cHighRsi = rsiAt(curHighIdx);
    if (pHighRsi != null && cHighRsi != null && curHigh > prevHigh * 1.002 && cHighRsi <= pHighRsi - 3.5 && cHighRsi >= 50) {
      return 'bear';
    }
    return null;
  }

  function detectSwingLevels(candles, left = 2, right = 2, maxLookback = 54) {
    if (!Array.isArray(candles) || candles.length < left + right + 5) return { highs: [], lows: [] };
    const start = Math.max(left, candles.length - maxLookback);
    const end = candles.length - right - 1;
    const highs = [];
    const lows = [];
    for (let i = start; i <= end; i++) {
      let isHigh = true;
      let isLow = true;
      for (let j = i - left; j <= i + right; j++) {
        if (j === i) continue;
        if (candles[j].high >= candles[i].high) isHigh = false;
        if (candles[j].low <= candles[i].low) isLow = false;
        if (!isHigh && !isLow) break;
      }
      if (isHigh) highs.push({ price: candles[i].high, age: candles.length - 1 - i });
      if (isLow) lows.push({ price: candles[i].low, age: candles.length - 1 - i });
    }
    highs.sort((a, b) => a.age - b.age);
    lows.sort((a, b) => a.age - b.age);
    return { highs, lows };
  }

  function calcCandleMetrics(candles, tfMode = '1h') {
    if (!Array.isArray(candles) || candles.length < 15) {
      const defMove = tfMode === '15m' ? 1.8 : tfMode === '4h' ? 3.5 : 2.6;
      return {
        medianBarRangePct: defMove * 0.35,
        expectedSwingPct: defMove,
        wickRejection: null,
        volRatio: 1,
        volCompression: 1,
        compressionLabel: '波動正常'
      };
    }
    const recent = candles.slice(-24);
    const ranges = recent
      .map(c => (c.close > 0 ? ((c.high - c.low) / c.close) * 100 : 0))
      .filter(v => v > 0)
      .sort((a, b) => a - b);
    const medRange = ranges.length ? ranges[Math.floor(ranges.length / 2)] : 1.0;

    // 推算未來約 10～14 小時內「合理預期可達振幅 %」（避免止盈設成只有極端暴漲暴跌才碰得到）
    const mult = tfMode === '15m' ? 4.8 : tfMode === '4h' ? 1.75 : 3.0;
    const rawExp = medRange * mult;
    const last12 = candles.slice(tfMode === '15m' ? -48 : tfMode === '4h' ? -4 : -12);
    const h12 = Math.max(...last12.map(c => c.high));
    const l12 = Math.min(...last12.map(c => c.low));
    const lastC = candles[candles.length - 1].close || 1;
    const actualSpan = lastC > 0 ? ((h12 - l12) / lastC) * 100 : rawExp;
    const expectedSwingPct = Math.max(0.9, Math.min(9.0, Number((rawExp * 0.55 + actualSpan * 0.45).toFixed(2))));

    // 近 3 根 K 線是否出現長影線拒絕（下影線長=低檔買盤吸收；上影線長=高檔賣壓拒絕）
    let wickRejection = null;
    for (let i = candles.length - 1; i >= Math.max(0, candles.length - 3); i--) {
      const c = candles[i];
      const full = c.high - c.low;
      if (full <= 0) continue;
      const body = Math.abs(c.close - c.open);
      const upper = c.high - Math.max(c.open, c.close);
      const lower = Math.min(c.open, c.close) - c.low;
      if (lower >= full * 0.46 && lower >= body * 1.65) { wickRejection = 'bull'; break; }
      if (upper >= full * 0.46 && upper >= body * 1.65) { wickRejection = 'bear'; break; }
    }

    const rVol = candles.slice(-6).reduce((s, c) => s + (c.vol || 0), 0) / 6;
    const pVol = candles.slice(-24, -6).reduce((s, c) => s + (c.vol || 0), 0) / Math.max(1, candles.slice(-24, -6).length);
    const volRatio = pVol > 0 ? rVol / pVol : 1;

    const atr5 = calcATR(candles.slice(-14), 5);
    const atr14 = calcATR(candles, 14);
    const volCompression = (atr5 && atr14 && atr14 > 0) ? (atr5 / atr14) : 1;
    const compressionLabel = volCompression < 0.78 ? '波動壓縮(易變盤)' : volCompression > 1.35 ? '波動擴張(易插針)' : '波動常態';

    return {
      medianBarRangePct: Number(medRange.toFixed(2)),
      expectedSwingPct,
      wickRejection,
      volRatio: Number(volRatio.toFixed(2)),
      volCompression: Number(volCompression.toFixed(2)),
      compressionLabel
    };
  }

  function formatExPrice(n) {
    if (n == null || !Number.isFinite(Number(n))) return '—';
    const v = Number(n);
    if (v >= 1000) return v.toLocaleString('zh-TW', { maximumFractionDigits: 1 });
    if (v >= 10) return v.toLocaleString('zh-TW', { maximumFractionDigits: 3 });
    return v.toLocaleString('zh-TW', { maximumFractionDigits: 4 });
  }

  function roundCleanMargin(val) {
    if (!Number.isFinite(val) || val < 10000) return 0;
    if (val >= 10000000) return Math.round(val / 100000) * 100000;
    if (val >= 1000000) return Math.round(val / 10000) * 10000;
    if (val >= 100000) return Math.round(val / 5000) * 5000;
    return Math.round(val / 1000) * 1000;
  }

  async function fetchPublicKlines(symbol, interval, limit = 60) {
    const okxMap = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1D' };
    const endpoints = [
      {
        name: 'Binance Vision',
        url: `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
        parse: rows => rows.map(r => ({
          open: parseFloat(r[1]), high: parseFloat(r[2]), low: parseFloat(r[3]), close: parseFloat(r[4]), vol: parseFloat(r[5])
        }))
      },
      {
        name: 'Binance API',
        url: `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
        parse: rows => rows.map(r => ({
          open: parseFloat(r[1]), high: parseFloat(r[2]), low: parseFloat(r[3]), close: parseFloat(r[4]), vol: parseFloat(r[5])
        }))
      },
      {
        name: 'OKX Public',
        url: `https://www.okx.com/api/v5/market/candles?instId=${symbol.replace(/USDT$/i, '-USDT')}&bar=${okxMap[interval] || '15m'}&limit=${Math.min(100, limit)}`,
        parse: json => (json?.data || []).slice().reverse().map(r => ({
          open: parseFloat(r[1]), high: parseFloat(r[2]), low: parseFloat(r[3]), close: parseFloat(r[4]), vol: parseFloat(r[5])
        }))
      }
    ];

    let lastErr = null;
    for (const ep of endpoints) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tid = ctrl ? setTimeout(() => ctrl.abort(), 5500) : null;
        const res = await fetch(ep.url, {
          method: 'GET',
          mode: 'cors',
          cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (tid) clearTimeout(tid);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const candles = ep.parse(json).filter(c => Number.isFinite(c.close) && c.close > 0);
        if (candles.length >= 25) {
          return { candles, source: ep.name };
        }
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('無法取得公開即時 K 線');
  }

  async function scanGamePricesFallback(symbols) {
    const map = {};
    if (!isOnExchangePage()) return map;
    readExchangeSnapshot();
    const origSym = state.ex.symbol;
    if (origSym && state.ex.price) {
      map[origSym] = { price: state.ex.price, changeText: state.ex.changeText };
    }
    const sel = document.getElementById('exSymbol');
    if (!sel || state.ex.running) return map;

    for (const sym of symbols) {
      if (map[sym]) continue;
      try {
        await ensureExchangeSymbol(sym, 550);
        if (state.ex.symbol === sym && state.ex.price) {
          map[sym] = { price: state.ex.price, changeText: state.ex.changeText };
        }
      } catch (_) { /* ignore */ }
    }
    // 切回原本幣種
    if (origSym && state.ex.symbol !== origSym) {
      try { await ensureExchangeSymbol(origSym, 450); } catch (_) { /* ignore */ }
    }
    return map;
  }

  // 統一 0～100 推薦評分標準：接近 100 = 越建議操作（買多／買空皆同）；接近 0 = 越不建議／觀望
  function calcUnifiedSpotScore(dirScore, triggerThr = 14) {
    const d = Number.isFinite(dirScore) ? dirScore : 50;
    const thr = Math.max(10, Number(triggerThr) || 14);
    const strength = Math.abs(d - 50);
    if (strength < thr) {
      return Math.max(10, Math.min(58, Math.round(20 + (strength / thr) * 38)));
    }
    return Math.max(65, Math.min(98, Math.round(65 + ((strength - thr) / Math.max(1, 45 - thr)) * 33)));
  }

  function analyzeSymbolFromCandles(symbol, candles, htfCandles, gamePrice, riskCfg, sourceName, opts = {}) {
    const ticker = symbol.replace(/USDT$/i, '');
    const tfMode = opts.tfMode || settings.ex.analysisTimeframe || '1h';
    const macro = opts.macro || state.ex.analysis.macro || {};
    const posData = macro?.positioningMap?.[symbol] || null;
    const fundingPct = macro?.fundingMap?.[symbol] ?? null;
    const btcCtx = opts.btcContext || null;

    const closes = candles.map(c => c.close);
    const klineLast = closes[closes.length - 1];
    const klineFirst24 = closes[Math.max(0, closes.length - 24)];
    const changePct = klineFirst24 > 0 ? ((klineLast - klineFirst24) / klineFirst24) * 100 : 0;

    // 若遊戲內價格與公開盤存在比例差，價格區間自動等比對應遊戲現價
    const price = (gamePrice && gamePrice > 0) ? gamePrice : klineLast;
    const scale = (gamePrice && gamePrice > 0 && Math.abs(gamePrice - klineLast) / klineLast > 0.05)
      ? (gamePrice / klineLast) : 1;

    const ema7 = calcEMA(closes, 7);
    const ema21 = calcEMA(closes, 21);
    const ema50 = calcEMA(closes, Math.min(50, closes.length));
    const rsi = calcRSI(closes, 14);
    const macd = calcMACD(closes);
    const bb = calcBollinger(closes, 20, 2);
    const atr = calcATR(candles, 14);
    const atrPct = (atr && klineLast > 0) ? (atr / klineLast) * 100 : 1.0;

    // 新加入多因子結構變數（全部來自 K 線本身）
    const adxInfo = calcADX(candles, 14) || { adx: 22, plusDI: 20, minusDI: 20, regime: 'transition', regimeLabel: '轉折整理' };
    const obvInfo = calcOBVTrend(candles, 20);
    const rsiDiv = calcRsiDivergence(candles, 28);
    const candleM = calcCandleMetrics(candles, tfMode);
    const isTrend = adxInfo.regime === 'trend';
    const isRange = adxInfo.regime === 'range';

    const htfCloses = htfCandles ? htfCandles.map(c => c.close) : [];
    const htfEma7 = htfCloses.length >= 21 ? calcEMA(htfCloses, 7) : null;
    const htfEma21 = htfCloses.length >= 21 ? calcEMA(htfCloses, 21) : null;
    const htfBull = htfEma7 != null && htfEma21 != null ? htfEma7 > htfEma21 : null;

    // 依市場體制動態切換權重：趨勢盤重均線/ADX/量能，震盪盤重 RSI/布林/背離/影線
    const wTrend = isTrend ? 1.25 : isRange ? 0.72 : 1.0;
    const wRev = isRange ? 1.32 : isTrend ? 0.72 : 1.0;

    let pts = 0;
    const reasons = [];

    // 1. 均線結構與 ADX/DI 趨勢強度
    if (ema7 != null && ema21 != null) {
      if (klineLast > ema7 && ema7 > ema21) {
        pts += Math.round(14 * wTrend);
        reasons.push(`均線多頭排列（${adxInfo.regimeLabel}・ADX ${adxInfo.adx}）`);
      } else if (klineLast < ema7 && ema7 < ema21) {
        pts -= Math.round(14 * wTrend);
        reasons.push(`均線空頭排列（${adxInfo.regimeLabel}・ADX ${adxInfo.adx}）`);
      } else if (ema7 > ema21) {
        pts += Math.round(6 * wTrend);
      } else {
        pts -= Math.round(6 * wTrend);
      }
    }
    if (ema50 != null) {
      pts += (klineLast > ema50 ? 4 : -4) * (isTrend ? 1.2 : 0.8);
    }
    if (isTrend) {
      pts += adxInfo.plusDI > adxInfo.minusDI ? 6 : adxInfo.minusDI > adxInfo.plusDI ? -6 : 0;
    }

    // 2. 高週期大趨勢確認
    if (htfBull === true) pts += Math.round(9 * wTrend);
    else if (htfBull === false) pts -= Math.round(9 * wTrend);

    // 3. RSI 超買／超賣＋動能
    if (rsi != null) {
      if (rsi < 30) {
        pts += Math.round(11 * wRev);
        reasons.push(`RSI ${rsi.toFixed(0)} 偏低超賣，${isRange ? '震盪盤易反彈' : '留意短彈或鈍化'}`);
      } else if (rsi > 72) {
        pts -= Math.round(11 * wRev);
        reasons.push(`RSI ${rsi.toFixed(0)} 過熱超買，${isRange ? '震盪盤易回檔' : '追多風險偏高'}`);
      } else if (rsi >= 53 && rsi <= 68) {
        pts += Math.round(5 * wTrend);
      } else if (rsi >= 32 && rsi <= 47) {
        pts -= Math.round(5 * wTrend);
      }
    }

    // 4. MACD 動能方向
    if (macd) {
      if (macd.hist > 0 && macd.histRising) pts += 7;
      else if (macd.hist < 0 && !macd.histRising) pts -= 7;
      else if (macd.hist > 0) pts += 2;
      else pts -= 2;
    }

    // 5. 布林通道高低位（震盪盤提高權重）
    if (bb) {
      if (bb.pctB < 0.16) {
        pts += Math.round(6 * wRev);
        if (reasons.length < 2) reasons.push('貼近布林下軌支撐，下跌空間相對有限');
      } else if (bb.pctB > 0.84) {
        pts -= Math.round(6 * wRev);
        if (reasons.length < 2) reasons.push('逼近布林上軌壓力，容易遇壓回測');
      }
    }

    // 6. 量能 OBV 確認、RSI 背離與長影線吸收
    if (obvInfo.bias === 'up') pts += 4;
    else if (obvInfo.bias === 'down') pts -= 4;
    if (obvInfo.divergence === 'bull') {
      pts += 5;
      if (reasons.length < 3) reasons.push('量價底背離：買盤暗中承接');
    } else if (obvInfo.divergence === 'bear') {
      pts -= 5;
      if (reasons.length < 3) reasons.push('量價頂背離：漲勢量縮留意假突破');
    }
    if (rsiDiv === 'bull') {
      pts += 6;
      if (reasons.length < 3) reasons.push('出現 RSI 底背離反彈訊號');
    } else if (rsiDiv === 'bear') {
      pts -= 6;
      if (reasons.length < 3) reasons.push('出現 RSI 頂背離反轉訊號');
    }
    if (candleM.wickRejection === 'bull') pts += 3;
    else if (candleM.wickRejection === 'bear') pts -= 3;

    // 7. 永續持倉 OI 與散戶多空比（選填非阻塞，有讀到才加權）
    if (posData) {
      if (posData.lsRatio != null) {
        if (posData.lsRatio >= 2.0) pts -= 4;       // 散戶做多過熱，易洗多
        else if (posData.lsRatio <= 0.65) pts += 4; // 散戶做空擁擠，易軋空
      }
      if (posData.oiChangePct != null && Math.abs(posData.oiChangePct) >= 2.5) {
        const upPx = changePct > 0;
        if (posData.oiChangePct > 0) pts += upPx ? 3 : -3; // 增倉順勢確認
      }
    }
    if (fundingPct != null) {
      if (fundingPct >= 0.04) pts -= 3;
      else if (fundingPct <= -0.025) pts += 3;
    }

    // 8. BTC 領頭羊連動校正（僅針對 ETH / SOL，使用內部方向分數 dirScore）
    if (btcCtx && symbol !== 'BTCUSDT') {
      const btcDir = Number.isFinite(btcCtx.dirScore) ? btcCtx.dirScore : 50;
      if (btcCtx.regime === 'trend' && btcDir >= 66) pts += 4;
      else if (btcCtx.regime === 'trend' && btcDir <= 34) pts -= 4;
    }

    const dirScore = Math.max(5, Math.min(95, Math.round(50 + pts)));
    let action = 'wait';
    let actionLabel = '暫時觀望';
    const triggerThr = isRange ? 15 : 14;
    if (dirScore >= 50 + triggerThr) {
      action = 'long';
      actionLabel = dirScore >= 76 ? '強烈建議買多' : '建議買多';
    } else if (dirScore <= 50 - triggerThr) {
      action = 'short';
      actionLabel = dirScore <= 24 ? '強烈建議買空' : '建議買空';
    }
    const score = calcUnifiedSpotScore(dirScore, triggerThr);
    const confidence = score;

    if (action === 'wait') {
      reasons.length = 0;
      reasons.push(`${adxInfo.regimeLabel}（ADX ${adxInfo.adx}）多空訊號拉扯，建議先觀望或改掛「貼近快成交」計畫委託`);
    } else if (htfBull != null) {
      const aligned = (action === 'long' && htfBull) || (action === 'short' && !htfBull);
      reasons.push(aligned ? '大週期方向一致，屬順勢操作' : '屬短線逆勢波段，務必帶好止損並優先用 TP1');
    }

    const slRoiCapCfg = Number(riskCfg.slRoiCap) || 40;
    const tpRoiCapCfg = Number(riskCfg.tpRoiCap) || 120;
    const levFullAtr = Number(riskCfg.levFullAtrPct) || 1.2;
    const levDropAtr = Number(riskCfg.levDropAtrPct) || 2.2;
    const tfScale = tfMode === '4h' ? 0.52 : tfMode === '15m' ? 1.65 : 1.0;
    const normAtrPct = atrPct * tfScale;

    // 貼合體制與實際振幅的止損／雙階止盈（TP1 穩健鎖利 / TP2 波段目標）
    const slBase = tfMode === '4h' ? 0.60 : tfMode === '15m' ? 0.65 : 0.68;
    const slMin = tfMode === '4h' ? 1.05 : tfMode === '15m' ? 0.65 : 0.80;
    const slMax = tfMode === '4h' ? 2.6 : tfMode === '15m' ? 1.4 : 2.0;
    const slMovePct = Math.max(slMin, Math.min(slMax, atrPct * slBase * (riskCfg.slMult / 1.5)));
    const tp1RrBase = (Number(riskCfg.tp1Rr) || 1.40) + (isRange ? -0.10 : isTrend ? 0.10 : 0);
    const tp2RrBase = (Number(riskCfg.tp2Rr) || 1.95) + (isRange ? -0.20 : isTrend ? 0.15 : 0);
    const expCap1 = candleM.expectedSwingPct * (isRange ? 0.78 : 0.95);
    const expCap2 = candleM.expectedSwingPct * (isRange ? 1.20 : 1.55);
    const tp1MovePct = Math.max(slMovePct * 1.25, 0.30, Math.min(slMovePct * Math.max(1.25, tp1RrBase), expCap1));
    const tp2MovePct = Math.max(tp1MovePct * 1.32, Math.min(slMovePct * Math.max(tp1RrBase + 0.4, tp2RrBase), Math.max(tp1MovePct * 1.32, expCap2)));

    // 動態槓桿（依標準化波動率＋訊號強度，並自動避開強平距離）
    let leverage = riskCfg.baseLev;
    let levReason = '常規波動';
    const dirStrength = Math.abs(dirScore - 50);
    if (normAtrPct <= levFullAtr && dirStrength >= 18) {
      leverage = riskCfg.maxLev;
      levReason = '強訊號低波動';
    } else if (normAtrPct >= levDropAtr) {
      leverage = 5;
      levReason = `高波動降槓桿 (ATR ${atrPct.toFixed(1)}%)`;
    } else if (riskCfg.maxLev > riskCfg.baseLev && dirStrength < 18) {
      levReason = '訊號中等・保底';
    }
    if (!EX_LEVERAGES.includes(leverage)) leverage = 5;

    const allowedSpotLevs = EX_LEVERAGES.filter(l => l <= leverage);
    let safeSpotLev = 5;
    for (let li = allowedSpotLevs.length - 1; li >= 0; li--) {
      const cand = allowedSpotLevs[li];
      const safeCap = Math.min(slRoiCapCfg, calcEstLiqPct(cand) * cand * 0.72);
      if (slMovePct * cand <= safeCap * 1.15) {
        safeSpotLev = cand;
        break;
      }
    }
    if (safeSpotLev < leverage) {
      leverage = safeSpotLev;
      levReason = `防強平降為 ${leverage}x`;
    }

    const spotEffSlCap = Math.max(8, Math.min(slRoiCapCfg, Math.floor(calcEstLiqPct(leverage) * leverage * 0.72)));
    const spotBeRoi = leverage * EX_FEE_RATE_SIDE * 2 * 100;
    const slPct = Math.max(8, Math.min(spotEffSlCap, Math.round(slMovePct * leverage)));
    const minSpotTp1 = Math.max(Math.ceil(spotBeRoi * 3.0), Math.round(slPct * 1.30));
    const tp1Pct = Math.max(minSpotTp1, Math.min(tpRoiCapCfg, Math.round(tp1MovePct * leverage)));
    const tp2Pct = Math.max(tp1Pct + Math.max(6, Math.round(slPct * 0.40)), Math.min(tpRoiCapCfg, Math.round(tp2MovePct * leverage)));
    const useTp2 = settings.ex.planTpMode === 'tp2';
    const tpPct = useTp2 ? tp2Pct : tp1Pct;

    const mkPrice = roi => action === 'short'
      ? price * (1 - roi / (leverage * 100))
      : price * (1 + roi / (leverage * 100));
    const tpPrice = mkPrice(tpPct);
    const tp1Price = mkPrice(tp1Pct);
    const tp2Price = mkPrice(tp2Pct);
    const slPrice = action === 'short'
      ? price * (1 + slPct / (leverage * 100))
      : price * (1 - slPct / (leverage * 100));

    const supportPrice = bb ? bb.lower * scale : price * 0.98;
    const resistPrice = bb ? bb.upper * scale : price * 1.02;

    return {
      symbol,
      ticker,
      price,
      change24h: changePct,
      score,
      dirScore,
      confidence,
      action,
      actionLabel,
      reasonLines: reasons.slice(0, 3),
      leverage,
      levReason,
      tpPct,
      tp1Pct,
      tp2Pct,
      slPct,
      tpPrice,
      tp1Price,
      tp2Price,
      slPrice,
      supportPrice,
      resistPrice,
      margin: 0,
      marginPct: 0,
      estProfit: 0,
      estLoss: 0,
      source: sourceName,
      metrics: {
        ema7: ema7 ? ema7 * scale : null,
        ema21: ema21 ? ema21 * scale : null,
        rsi,
        adx: adxInfo.adx,
        plusDI: adxInfo.plusDI,
        minusDI: adxInfo.minusDI,
        regime: adxInfo.regime,
        regimeLabel: adxInfo.regimeLabel,
        obvBias: obvInfo.bias,
        obvDiv: obvInfo.divergence,
        rsiDiv,
        wickRejection: candleM.wickRejection,
        expectedSwingPct: candleM.expectedSwingPct,
        compressionLabel: candleM.compressionLabel,
        macdHist: macd ? macd.hist : null,
        bbPctB: bb ? bb.pctB * 100 : null,
        atrPct,
        oiChangePct: posData?.oiChangePct ?? null,
        lsRatio: posData?.lsRatio ?? null,
        htfTrend: htfBull === true ? '偏多' : htfBull === false ? '偏空' : '中性'
      }
    };
  }

  function analyzeSymbolFromDomFallback(symbol, domInfo, riskCfg) {
    const ticker = symbol.replace(/USDT$/i, '');
    const price = domInfo?.price || 0;
    const chgText = domInfo?.changeText || '';
    const chgNum = parseNumber(chgText.replace('−', '-')) ?? 0;
    let dirScore = 50;
    const reasons = [];

    if (chgNum >= 2.2 && chgNum <= 7.5) {
      dirScore = 68;
      reasons.push(`24h 漲勢明顯（${chgText || `+${chgNum}%`}），短線偏多但請設好止損`);
    } else if (chgNum > 7.5) {
      dirScore = 45;
      reasons.push(`24h 漲幅過大（${chgText}），追高風險高，建議觀望等拉回`);
    } else if (chgNum <= -2.2 && chgNum >= -7.5) {
      dirScore = 32;
      reasons.push(`24h 賣壓偏重（${chgText || `${chgNum}%`}），短線偏空整理`);
    } else if (chgNum < -7.5) {
      dirScore = 65;
      reasons.push(`24h 跌幅較深（${chgText}），留意超跌反彈機會`);
    } else {
      dirScore = 50;
      reasons.push('24h 漲跌幅平緩，目前偏震盪整理，建議先觀望');
    }

    const action = dirScore >= 64 ? 'long' : dirScore <= 36 ? 'short' : 'wait';
    const actionLabel = action === 'long' ? '建議買多' : action === 'short' ? '建議買空' : '暫時觀望';
    const score = calcUnifiedSpotScore(dirScore, 14);
    const leverage = riskCfg.baseLev;
    const slPct = riskCfg.label === '保守' ? 10 : riskCfg.label === '穩健' ? 12 : 15;
    const tpPct = Math.round(slPct * riskCfg.rr);
    const tpPrice = price ? (action === 'short' ? price * (1 - tpPct / (leverage * 100)) : price * (1 + tpPct / (leverage * 100))) : 0;
    const slPrice = price ? (action === 'short' ? price * (1 + slPct / (leverage * 100)) : price * (1 - slPct / (leverage * 100))) : 0;

    return {
      symbol, ticker, price, change24h: chgNum, score, dirScore,
      confidence: score,
      action, actionLabel,
      reasonLines: reasons,
      leverage, tpPct, slPct, tpPrice, slPrice,
      supportPrice: price ? price * 0.985 : 0,
      resistPrice: price ? price * 1.015 : 0,
      margin: 0, marginPct: 0, estProfit: 0, estLoss: 0,
      source: '遊戲盤面備援',
      metrics: { ema7: null, ema21: null, rsi: null, macdHist: null, bbPctB: null, atrPct: null, htfTrend: '僅24h' }
    };
  }

  function allocateCapitalAcrossCoins(items, balance, riskCfg) {
    const actionable = items.filter(it => it.action !== 'wait');
    let totalAllocated = 0;

    if (balance >= 10000 && actionable.length > 0) {
      const rawBudget = balance * Math.min(
        riskCfg.maxTotalPct,
        actionable.length * riskCfg.singleCapPct
      );
      const weights = actionable.map(it => Math.max(10, (Number(it.score) || 50) - 45));
      const weightSum = weights.reduce((s, w) => s + w, 0);

      actionable.forEach((it, idx) => {
        const share = rawBudget * (weights[idx] / weightSum);
        const capped = Math.min(share, balance * riskCfg.singleCapPct);
        let margin = roundCleanMargin(capped);
        if (margin < 10000 && balance - totalAllocated >= 10000) margin = 10000;
        if (totalAllocated + margin > balance) margin = roundCleanMargin(balance - totalAllocated);
        it.margin = Math.max(0, margin);
        it.marginPct = balance > 0 ? Math.round((it.margin / balance) * 1000) / 10 : 0;
        const fm = calcFeeMeta(it.margin, it.leverage, it.tpPct, it.slPct);
        it.estFee = fm.roundTripFee;
        it.estFeePct = fm.breakEvenRoi;
        it.suggestMinTpRoi = fm.suggestMinTpRoi;
        it.estProfit = fm.grossTpProfit;
        it.estNetProfit = fm.netTpProfit;
        it.estNetTpRoi = fm.netTpRoi;
        it.estLoss = fm.grossSlLoss;
        it.estNetLoss = fm.netSlLoss;
        totalAllocated += it.margin;
      });
    }

    // 結合現有實盤/模擬持倉狀態給出個人化提醒
    items.forEach(it => {
      const existing = settings.ex.dryRun
        ? state.ex.simPositions[it.symbol]
        : state.ex.realPositions.find(p => p.symbol === it.symbol);
      it.existingPos = existing || null;
      if (existing) {
        const dirTxt = existing.side === 'long' ? '多單' : '空單';
        if (it.action === 'wait') {
          it.existingAdvice = `目前持有 ${dirTxt}，盤勢轉震盪，建議維持止盈止損守護利潤、暫不加倉。`;
        } else if (existing.side === it.action) {
          it.existingAdvice = `目前已有同向 ${dirTxt}，方向與建議一致，可續抱或視風險小幅加倉。`;
        } else {
          it.existingAdvice = `⚠️ 你目前持有反向 ${dirTxt}，與分析方向相反，建議先檢查損益決定是否平倉再反手。`;
        }
      } else {
        it.existingAdvice = '';
      }
    });

    // 依統一推薦評分排序（越接近 100 排越前面）
    items.sort((a, b) => {
      if ((a.action !== 'wait') !== (b.action !== 'wait')) return a.action !== 'wait' ? -1 : 1;
      return (Number(b.score) || 0) - (Number(a.score) || 0);
    });

    return {
      totalAllocated,
      reserveCash: Math.max(0, balance - totalAllocated)
    };
  }

  /* ---- v1.5 市場情緒 / 資金費率與推薦計畫委託引擎 ---- */
  function translateFng(cls, val) {
    const c = String(cls || '').toLowerCase();
    if (c.includes('extreme fear')) return '極度恐慌';
    if (c.includes('fear')) return '恐慌';
    if (c.includes('extreme greed')) return '極度貪婪';
    if (c.includes('greed')) return '貪婪';
    if (c.includes('neutral')) return '中性';
    if (val != null) {
      if (val <= 25) return '極度恐慌';
      if (val <= 45) return '恐慌';
      if (val >= 75) return '極度貪婪';
      if (val >= 55) return '貪婪';
    }
    return '中性';
  }

  async function fetchFearAndGreed() {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 4500) : null;
      const res = await fetch('https://api.alternative.me/fng/?limit=2', {
        method: 'GET', mode: 'cors', cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (tid) clearTimeout(tid);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const rows = json?.data;
      if (!Array.isArray(rows) || !rows.length) return null;
      const val = parseInt(rows[0].value, 10);
      const prev = rows[1] ? parseInt(rows[1].value, 10) : null;
      if (!Number.isFinite(val)) return null;
      return {
        value: val,
        prev: Number.isFinite(prev) ? prev : null,
        label: translateFng(rows[0].value_classification, val)
      };
    } catch (_) {
      return null;
    }
  }

  async function fetchFundingRate(symbol) {
    const endpoints = [
      {
        url: `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${symbol}`,
        parse: j => {
          const r = parseFloat(j?.lastFundingRate);
          return Number.isFinite(r) ? r * 100 : null;
        }
      },
      {
        url: `https://www.okx.com/api/v5/public/funding-rate?instId=${symbol.replace(/USDT$/i, '-USDT-SWAP')}`,
        parse: j => {
          const r = parseFloat(j?.data?.[0]?.fundingRate);
          return Number.isFinite(r) ? r * 100 : null;
        }
      }
    ];
    for (const ep of endpoints) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tid = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
        const res = await fetch(ep.url, {
          method: 'GET', mode: 'cors', cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (tid) clearTimeout(tid);
        if (!res.ok) continue;
        const j = await res.json();
        const pct = ep.parse(j);
        if (pct != null && Number.isFinite(pct)) return pct;
      } catch (_) { /* ignore */ }
    }
    return null;
  }


  async function fetchFuturesPositioning(symbol) {
    const out = { oiChangePct: null, lsRatio: null };
    const safeGet = async url => {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tid = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
        const res = await fetch(url, {
          method: 'GET', mode: 'cors', cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (tid) clearTimeout(tid);
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      }
    };
    const [oiRows, lsRows] = await Promise.all([
      safeGet(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=1h&limit=6`),
      safeGet(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${symbol}&period=1h&limit=3`)
    ]);
    if (Array.isArray(oiRows) && oiRows.length >= 2) {
      const first = parseFloat(oiRows[0]?.sumOpenInterestValue || oiRows[0]?.sumOpenInterest);
      const last = parseFloat(oiRows[oiRows.length - 1]?.sumOpenInterestValue || oiRows[oiRows.length - 1]?.sumOpenInterest);
      if (Number.isFinite(first) && Number.isFinite(last) && first > 0) {
        out.oiChangePct = Number((((last - first) / first) * 100).toFixed(2));
      }
    }
    if (Array.isArray(lsRows) && lsRows.length >= 1) {
      const r = parseFloat(lsRows[lsRows.length - 1]?.longShortRatio);
      if (Number.isFinite(r) && r > 0) out.lsRatio = Number(r.toFixed(2));
    }
    return (out.oiChangePct != null || out.lsRatio != null) ? out : null;
  }

  function calcVWAP(candles) {
    if (!candles || !candles.length) return null;
    let pv = 0;
    let volSum = 0;
    candles.forEach(c => {
      const typical = (c.high + c.low + c.close) / 3;
      const v = c.vol > 0 ? c.vol : 1;
      pv += typical * v;
      volSum += v;
    });
    return volSum > 0 ? pv / volSum : null;
  }

  function clusterLevelCandidates(candidates, currentPrice, side, bandCfg = null, entryStyle = 'close') {
    const bMin = bandCfg?.minPct ?? 0.35;
    const bMax = bandCfg?.maxPct ?? 2.6;
    const tol = bandCfg?.clusterTol ?? 0.0045;
    const idealMin = bandCfg?.idealMin ?? 0.60;
    const idealMax = bandCfg?.idealMax ?? 1.60;
    const okMin = bandCfg?.okMin ?? 0.40;
    const okMax = bandCfg?.okMax ?? 2.10;

    // side === 'short' -> 嚴格高於現價；side === 'long' -> 嚴格低於現價
    const valid = candidates.filter(c => {
      if (!c || !Number.isFinite(c.price) || c.price <= 0) return false;
      const pct = ((c.price - currentPrice) / currentPrice) * 100;
      if (side === 'short') return pct >= bMin && pct <= bMax;
      return pct <= -bMin && pct >= -bMax;
    });
    if (!valid.length) return null;

    // 將距離 tol 內的支撐／壓力位聚合成共振區間
    const clusters = [];
    valid.forEach(cand => {
      const hit = clusters.find(cl => Math.abs(cl.center - cand.price) / cl.center <= tol);
      if (hit) {
        hit.weight += cand.weight;
        hit.sumW += cand.price * cand.weight;
        hit.center = hit.sumW / hit.weight;
        if (!hit.tags.includes(cand.tag)) hit.tags.push(cand.tag);
      } else {
        clusters.push({
          center: cand.price,
          sumW: cand.price * cand.weight,
          weight: cand.weight,
          tags: [cand.tag]
        });
      }
    });

    // 評分：共振權重越高越好，落在該週期×掛單距離的理想帶加分；close 模式微偏好較近第一關
    clusters.forEach(cl => {
      const distAbs = Math.abs(((cl.center - currentPrice) / currentPrice) * 100);
      let distBonus = 0;
      if (distAbs >= idealMin && distAbs <= idealMax) distBonus = 2.4;
      else if (distAbs >= okMin && distAbs <= okMax) distBonus = 0.9;
      else if (distAbs < okMin) distBonus = -1.2;
      else distBonus = -1.0;

      const proximityBonus = entryStyle === 'close'
        ? Math.max(-0.8, 0.9 - distAbs * 0.35)
        : entryStyle === 'deep'
          ? Math.min(0.8, distAbs * 0.12)
          : 0;
      cl.finalScore = cl.weight + distBonus + proximityBonus;
      cl.distAbs = distAbs;
    });

    clusters.sort((a, b) => b.finalScore - a.finalScore);
    return clusters[0];
  }

  function roundTriggerPrice(val) {
    if (!Number.isFinite(val)) return 0;
    if (val >= 1000) return Number(val.toFixed(1));
    if (val >= 10) return Number(val.toFixed(3));
    return Number(val.toFixed(4));
  }

  function getPlanTfProfile(tfMode, entryStyle = 'close') {
    const style = ['close', 'balanced', 'deep'].includes(entryStyle) ? entryStyle : 'close';
    const bands = {
      '15m': {
        close:    { minPct: 0.25, maxPct: 1.8, clusterTol: 0.0030, idealMin: 0.45, idealMax: 1.10, okMin: 0.30, okMax: 1.50 },
        balanced: { minPct: 0.45, maxPct: 3.0, clusterTol: 0.0040, idealMin: 0.80, idealMax: 1.80, okMin: 0.55, okMax: 2.50 },
        deep:     { minPct: 0.90, maxPct: 5.0, clusterTol: 0.0050, idealMin: 1.50, idealMax: 3.00, okMin: 1.10, okMax: 4.20 }
      },
      '1h': {
        close:    { minPct: 0.35, maxPct: 2.6, clusterTol: 0.0045, idealMin: 0.60, idealMax: 1.60, okMin: 0.40, okMax: 2.10 },
        balanced: { minPct: 0.70, maxPct: 4.8, clusterTol: 0.0055, idealMin: 1.20, idealMax: 2.80, okMin: 0.85, okMax: 3.80 },
        deep:     { minPct: 1.40, maxPct: 8.5, clusterTol: 0.0065, idealMin: 2.40, idealMax: 5.00, okMin: 1.70, okMax: 6.80 }
      },
      '4h': {
        close:    { minPct: 0.55, maxPct: 3.8, clusterTol: 0.0060, idealMin: 0.90, idealMax: 2.20, okMin: 0.60, okMax: 3.00 },
        balanced: { minPct: 1.00, maxPct: 6.8, clusterTol: 0.0075, idealMin: 1.80, idealMax: 4.20, okMin: 1.25, okMax: 5.50 },
        deep:     { minPct: 2.20, maxPct: 12.0, clusterTol: 0.0090, idealMin: 3.50, idealMax: 7.20, okMin: 2.60, okMax: 9.50 }
      }
    };
    const styleLabel = style === 'close' ? '貼近快成交' : style === 'deep' ? '深水接針' : '標準波段';
    const band = bands[tfMode]?.[style] || bands['1h'].close;

    if (tfMode === '15m') {
      return {
        tf: '15m', htf: '1h', pairLabel: '15m＋1h', entryStyle: style, styleLabel,
        rangeLabel: '24h 區間', longLabel: '15m', htfLabel: '1h',
        shortBars: 48, prevBars: 48, longBars: 96, volBars: 12,
        band, atrRefScale: 1.65,
        slBaseMult: 0.65, slMin: 0.65, slMax: 1.4,
        fallbackMult: style === 'close' ? 0.65 : style === 'deep' ? 1.55 : 1.0,
        nearTag: '近12h高點', farTag: '近24h前高', nearLowTag: '近12h低點', farLowTag: '近24h前低',
        vwapTag: '12h均價帶'
      };
    }
    if (tfMode === '4h') {
      return {
        tf: '4h', htf: '1d', pairLabel: '4h＋1d', entryStyle: style, styleLabel,
        rangeLabel: '7日區間', longLabel: '4h', htfLabel: '1d',
        shortBars: 42, prevBars: 42, longBars: 84, volBars: 12,
        band, atrRefScale: 0.52,
        slBaseMult: 0.60, slMin: 1.05, slMax: 2.6,
        fallbackMult: style === 'close' ? 0.45 : style === 'deep' ? 1.40 : 0.85,
        nearTag: '近7日高點', farTag: '近14日前高', nearLowTag: '近7日低點', farLowTag: '近14日前低',
        vwapTag: '7日均價帶'
      };
    }
    return {
      tf: '1h', htf: '4h', pairLabel: '1h＋4h', entryStyle: style, styleLabel,
      rangeLabel: '48h 區間', longLabel: '1h', htfLabel: '4h',
      shortBars: 48, prevBars: 24, longBars: 120, volBars: 12,
      band, atrRefScale: 1.0,
      slBaseMult: 0.68, slMin: 0.80, slMax: 2.0,
      fallbackMult: style === 'close' ? 0.55 : style === 'deep' ? 1.50 : 0.95,
      nearTag: '近2天高點', farTag: '近5天前高', nearLowTag: '近2天低點', farLowTag: '近5天前低',
      vwapTag: '2日均價帶'
    };
  }

  function gradeFromPlanScore(score) {
    if (score >= 78) return { grade: 'S', priority: 'top', label: 'S 首選・優先投注' };
    if (score >= 65) return { grade: 'A', priority: 'primary', label: 'A 較優先・可分批' };
    if (score >= 50) return { grade: 'B', priority: 'secondary', label: 'B 觀望・備用' };
    return { grade: 'C', priority: 'defensive', label: 'C 逆勢輕倉・略過' };
  }

  function computeSafePlanLeverage(desiredLev, slMovePct, slRoiCapCfg) {
    const allowed = EX_LEVERAGES.filter(l => l <= desiredLev);
    let safeLev = 5;
    for (let i = allowed.length - 1; i >= 0; i--) {
      const cand = allowed[i];
      const liqSafeRoi = calcEstLiqPct(cand) * cand * 0.72;
      const effCap = Math.min(slRoiCapCfg, liqSafeRoi);
      if (slMovePct * cand <= effCap * 1.15) {
        safeLev = cand;
        break;
      }
    }
    return safeLev;
  }

  function computePlannedOrdersForSymbol(symbol, baseCandles, htfCandles, gamePrice, riskCfg, macro, tfMode = '1h', spotDirScore = null, entryStyle = 'close', btcContext = null) {
    const ticker = symbol.replace(/USDT$/i, '');
    const tfCfg = getPlanTfProfile(tfMode, entryStyle);
    const activeTpMode = settings.ex.planTpMode === 'tp2' ? 'tp2' : 'tp1';
    const fngVal = macro?.fngValue;
    const fundingPct = macro?.fundingMap?.[symbol] ?? null;
    const posData = macro?.positioningMap?.[symbol] || null;
    const slRoiCapCfg = Number(riskCfg.slRoiCap) || 40;
    const tpRoiCapCfg = Number(riskCfg.tpRoiCap) || 120;
    const levFullAtr = Number(riskCfg.levFullAtrPct) || 1.2;
    const levDropAtr = Number(riskCfg.levDropAtrPct) || 2.2;
    const hasKlines = Array.isArray(baseCandles) && baseCandles.length >= 24;

    if (!hasKlines) {
      // 遊戲盤面備援：依現價、週期與掛單距離估算
      const price = gamePrice || 0;
      if (!price) return null;
      const basePct = Number(((tfCfg.band.idealMin + tfCfg.band.idealMax) / 2).toFixed(2));
      const lev = riskCfg.baseLev;
      const slMove = Math.max(tfCfg.slMin, Math.min(tfCfg.slMax, basePct * 0.85 * (riskCfg.slMult / 1.5)));
      const effSlCap = Math.max(8, Math.min(slRoiCapCfg, Math.floor(calcEstLiqPct(lev) * lev * 0.72)));
      const beRoi = lev * EX_FEE_RATE_SIDE * 2 * 100;
      const slRoiPct = Math.max(8, Math.min(effSlCap, Math.round(slMove * lev)));
      const minTp1Roi = Math.max(Math.ceil(beRoi * 3.0), Math.round(slRoiPct * 1.30));
      const tp1RoiPct = Math.max(minTp1Roi, Math.min(tpRoiCapCfg, Math.round(slMove * (riskCfg.tp1Rr || 1.40) * lev)));
      const tp2RoiPct = Math.max(tp1RoiPct + Math.max(6, Math.round(slRoiPct * 0.40)), Math.min(tpRoiCapCfg, Math.round(slMove * (riskCfg.tp2Rr || 1.95) * lev)));
      const tpRoiPct = activeTpMode === 'tp2' ? tp2RoiPct : tp1RoiPct;
      const realRr = Number(((tpRoiPct - beRoi) / (slRoiPct + beRoi)).toFixed(2));
      const realRr1 = Number(((tp1RoiPct - beRoi) / (slRoiPct + beRoi)).toFixed(2));
      const realRr2 = Number(((tp2RoiPct - beRoi) / (slRoiPct + beRoi)).toFixed(2));
      const needWinRate = Math.round(((slRoiPct + beRoi) / (tpRoiPct + slRoiPct)) * 100);

      const buildSimple = side => {
        const isShort = side === 'short';
        const trig = roundTriggerPrice(price * (isShort ? (1 + basePct / 100) : (1 - basePct / 100)));
        const mkP = roi => roundTriggerPrice(trig * (isShort ? (1 - roi / (lev * 100)) : (1 + roi / (lev * 100))));
        const slPrice = roundTriggerPrice(trig * (isShort ? (1 + slRoiPct / (lev * 100)) : (1 - slRoiPct / (lev * 100))));
        const tp1Price = mkP(tp1RoiPct);
        const tp2Price = mkP(tp2RoiPct);
        const tpPrice = activeTpMode === 'tp2' ? tp2Price : tp1Price;
        let beTriggerRoiPct = Math.max(Math.ceil(beRoi * 2.0), Math.round(tp1RoiPct * 0.58));
        if (beTriggerRoiPct >= tp1RoiPct) beTriggerRoiPct = Math.max(Math.ceil(beRoi * 1.5), tp1RoiPct - 2);
        const beTriggerPrice = mkP(beTriggerRoiPct);
        const bePrice = mkP(beRoi * 1.1);
        const scoreParts = { trend: 12, confluence: 9, distance: 15, sentiment: 8, rrMomentum: realRr >= 1.25 ? 9 : 6 };
        const planScore = Math.max(5, Math.min(98, scoreParts.trend + scoreParts.confluence + scoreParts.distance + scoreParts.sentiment + scoreParts.rrMomentum));
        const graded = gradeFromPlanScore(planScore);
        return {
          id: `${symbol}_${side}`,
          symbol, ticker, side,
          title: isShort ? `漲到 ${formatExPrice(trig)} 預約買空` : `跌到 ${formatExPrice(trig)} 預約買多`,
          priority: graded.priority,
          priorityLabel: graded.label,
          grade: graded.grade,
          planScore,
          scoreParts,
          triggerPrice: trig,
          distPct: Number((isShort ? basePct : -basePct).toFixed(2)),
          fillProbLabel: '中（備援估算）',
          leverage: lev,
          levReason: '備援模式・基準倍率',
          margin: 0, marginPct: 0, allocRole: '',
          tpPrice, tp1Price, tp2Price, slPrice,
          tpRoiPct, tp1RoiPct, tp2RoiPct, slRoiPct, activeTpMode,
          beTriggerRoiPct, beTriggerPrice, bePrice,
          rr: Number((tpRoiPct / slRoiPct).toFixed(2)),
          realRr, realRr1, realRr2, needWinRate,
          estProfit: 0, estLoss: 0,
          confluenceCount: 1,
          reasons: [isShort ? `依經驗波動估計壓力位（約 +${basePct.toFixed(1)}%）` : `依經驗波動估計支撐位（約 -${basePct.toFixed(1)}%）`],
          existingWarning: '',
          _edgeScore: 0
        };
      };

      return {
        symbol, ticker, price, htfTrend: '僅24h估算',
        regime: 'transition', regimeLabel: '備援估算', adx: null, expectedSwingPct: basePct * 1.5,
        compressionLabel: '—',
        tfMode, tfPairLabel: tfCfg.pairLabel, rangeLabel: tfCfg.rangeLabel,
        entryStyle: tfCfg.entryStyle, styleLabel: tfCfg.styleLabel,
        lowRange: price * (1 - basePct / 100),
        highRange: price * (1 + basePct / 100),
        low48h: price * (1 - basePct / 100),
        high48h: price * (1 + basePct / 100),
        vwapRange: price,
        fundingRate: fundingPct,
        oiChangePct: posData?.oiChangePct ?? null,
        lsRatio: posData?.lsRatio ?? null,
        rangeNote: '無法取得外部 K 線，改用經驗波動比例估算',
        orders: [buildSimple('short'), buildSimple('long')]
      };
    }

    const closesBase = baseCandles.map(c => c.close);
    const klineLast = closesBase[closesBase.length - 1];
    const price = (gamePrice && gamePrice > 0) ? gamePrice : klineLast;
    const scale = (gamePrice && gamePrice > 0 && Math.abs(gamePrice - klineLast) / klineLast > 0.05)
      ? (gamePrice / klineLast) : 1;

    // 依所選週期動態切分近段／前段／長段結構
    const barsShort = baseCandles.slice(-tfCfg.shortBars);
    const barsPrev = baseCandles.length >= (tfCfg.shortBars + tfCfg.prevBars)
      ? baseCandles.slice(-(tfCfg.shortBars + tfCfg.prevBars), -tfCfg.shortBars)
      : baseCandles.slice(0, Math.max(6, Math.floor(baseCandles.length / 2)));
    const barsLong = baseCandles.slice(-tfCfg.longBars);

    const highShort = Math.max(...barsShort.map(c => c.high)) * scale;
    const lowShort = Math.min(...barsShort.map(c => c.low)) * scale;
    const highLong = Math.max(...barsLong.map(c => c.high)) * scale;
    const lowLong = Math.min(...barsLong.map(c => c.low)) * scale;
    const vwapRaw = calcVWAP(barsShort);
    const vwapRange = vwapRaw ? vwapRaw * scale : price;

    // 經典 Pivot Point
    const pHigh = Math.max(...barsPrev.map(c => c.high)) * scale;
    const pLow = Math.min(...barsPrev.map(c => c.low)) * scale;
    const pClose = barsPrev[barsPrev.length - 1].close * scale;
    const pivotP = (pHigh + pLow + pClose) / 3;
    const pivotR1 = 2 * pivotP - pLow;
    const pivotR2 = pivotP + (pHigh - pLow);
    const pivotS1 = 2 * pivotP - pHigh;
    const pivotS2 = pivotP - (pHigh - pLow);

    const bbBase = calcBollinger(closesBase, 20, 2);
    const bbInner = calcBollinger(closesBase, 20, 1.0);
    const ema7Base = calcEMA(closesBase, 7);
    const ema21Base = calcEMA(closesBase, 21);
    const ema50Base = closesBase.length >= 50 ? calcEMA(closesBase, 50) * scale : null;
    const atrBaseRaw = calcATR(baseCandles, 14);
    const atrBasePct = (atrBaseRaw && klineLast > 0) ? (atrBaseRaw / klineLast) * 100 : (tfMode === '4h' ? 2.2 : tfMode === '15m' ? 0.65 : 1.0);
    const atrNormPct = atrBasePct * tfCfg.atrRefScale;

    // 新加入體制與結構變數
    const adxInfo = calcADX(baseCandles, 14) || { adx: 22, plusDI: 20, minusDI: 20, regime: 'transition', regimeLabel: '轉折整理' };
    const obvInfo = calcOBVTrend(baseCandles, 20);
    const rsiDiv = calcRsiDivergence(baseCandles, 28);
    const candleM = calcCandleMetrics(baseCandles, tfMode);
    const swings = detectSwingLevels(baseCandles, 2, 2, 54);
    const isTrend = adxInfo.regime === 'trend';
    const isRange = adxInfo.regime === 'range';

    const baseBull = ema7Base != null && ema21Base != null ? (ema7Base > ema21Base ? 1 : -1) : 0;

    let htfTrend = '震盪';
    let htfScore = 0;
    let bbHtfUpper = null;
    let bbHtfLower = null;
    let ema21Htf = null;

    if (Array.isArray(htfCandles) && htfCandles.length >= 22) {
      const cH = htfCandles.map(c => c.close);
      const e7 = calcEMA(cH, 7);
      const e21 = calcEMA(cH, 21);
      ema21Htf = e21 ? e21 * scale : null;
      const lastH = cH[cH.length - 1];
      if (e7 && e21) {
        if (lastH > e7 && e7 > e21) { htfTrend = '偏多'; htfScore = 1; }
        else if (lastH < e7 && e7 < e21) { htfTrend = '偏空'; htfScore = -1; }
      }
      const bH = calcBollinger(cH, 20, 2);
      if (bH) {
        bbHtfUpper = bH.upper * scale;
        bbHtfLower = bH.lower * scale;
      }
    }

    // 依掛單距離風格調整權重：close 模式優先第一道均線／中軌／近期轉折點，deep 模式優先外側極端
    const st = tfCfg.entryStyle;
    const wNearPullback = st === 'close' ? 3.1 : st === 'balanced' ? 2.2 : 1.0;
    const wSwing = st === 'close' ? 2.9 : st === 'balanced' ? 2.4 : 1.6;
    const wMidPivot = st === 'close' ? 2.8 : st === 'balanced' ? 2.3 : 1.2;
    const wExtreme = st === 'close' ? 1.5 : st === 'balanced' ? 2.6 : 3.2;

    const ema7S = ema7Base ? ema7Base * scale : null;
    const ema21S = ema21Base ? ema21Base * scale : null;
    const bbMidS = bbBase ? bbBase.mid * scale : null;
    const nearSwingHigh = swings.highs.find(h => h.price * scale > price * (1 + tfCfg.band.minPct / 100));
    const nearSwingLow = swings.lows.find(l => l.price * scale < price * (1 - tfCfg.band.minPct / 100));

    // 阻力候選（預約買空）
    const resCands = [
      { price: ema7S && ema7S > price ? ema7S : null, weight: wNearPullback * 0.85, tag: `${tfCfg.longLabel} EMA7壓力` },
      { price: ema21S && ema21S > price ? ema21S : null, weight: wNearPullback, tag: `${tfCfg.longLabel} EMA21壓力` },
      { price: bbMidS && bbMidS > price ? bbMidS : null, weight: wNearPullback * 0.88, tag: '布林中軌壓力' },
      { price: bbInner && bbInner.upper * scale > price ? bbInner.upper * scale : null, weight: wNearPullback * 0.92, tag: '布林1σ壓力' },
      { price: nearSwingHigh ? nearSwingHigh.price * scale : null, weight: wSwing, tag: '近波段高點' },
      { price: pivotP > price ? pivotP : null, weight: wMidPivot * 0.9, tag: 'Pivot中軸' },
      { price: vwapRange > price ? vwapRange : null, weight: wMidPivot, tag: tfCfg.vwapTag },
      { price: pivotR1, weight: wMidPivot * 0.95, tag: 'R1壓力位' },
      { price: bbBase ? bbBase.upper * scale : null, weight: st === 'close' ? 1.9 : 2.3, tag: `${tfCfg.longLabel}布林上軌` },
      { price: ema50Base && ema50Base > price ? ema50Base : null, weight: 1.8, tag: `${tfCfg.longLabel}均線壓力` },
      { price: ema21Htf && ema21Htf > price ? ema21Htf : null, weight: 2.0, tag: `${tfCfg.htfLabel}均線壓力` },
      { price: highShort, weight: wExtreme, tag: tfCfg.nearTag },
      { price: pivotR2, weight: wExtreme * 0.85, tag: 'R2強壓力' },
      { price: bbHtfUpper, weight: wExtreme * 0.9, tag: `${tfCfg.htfLabel}布林上軌` },
      { price: highLong, weight: wExtreme * 0.8, tag: tfCfg.farTag }
    ];

    // 支撐候選（預約買多）
    const supCands = [
      { price: ema7S && ema7S < price ? ema7S : null, weight: wNearPullback * 0.85, tag: `${tfCfg.longLabel} EMA7支撐` },
      { price: ema21S && ema21S < price ? ema21S : null, weight: wNearPullback, tag: `${tfCfg.longLabel} EMA21支撐` },
      { price: bbMidS && bbMidS < price ? bbMidS : null, weight: wNearPullback * 0.88, tag: '布林中軌支撐' },
      { price: bbInner && bbInner.lower * scale < price ? bbInner.lower * scale : null, weight: wNearPullback * 0.92, tag: '布林1σ支撐' },
      { price: nearSwingLow ? nearSwingLow.price * scale : null, weight: wSwing, tag: '近波段低點' },
      { price: pivotP < price ? pivotP : null, weight: wMidPivot * 0.9, tag: 'Pivot中軸' },
      { price: vwapRange < price ? vwapRange : null, weight: wMidPivot, tag: tfCfg.vwapTag },
      { price: pivotS1, weight: wMidPivot * 0.95, tag: 'S1支撐位' },
      { price: bbBase ? bbBase.lower * scale : null, weight: st === 'close' ? 1.9 : 2.3, tag: `${tfCfg.longLabel}布林下軌` },
      { price: ema50Base && ema50Base < price ? ema50Base : null, weight: 1.8, tag: `${tfCfg.longLabel}均線支撐` },
      { price: ema21Htf && ema21Htf < price ? ema21Htf : null, weight: 2.0, tag: `${tfCfg.htfLabel}均線支撐` },
      { price: lowShort, weight: wExtreme, tag: tfCfg.nearLowTag },
      { price: pivotS2, weight: wExtreme * 0.85, tag: 'S2強支撐' },
      { price: bbHtfLower, weight: wExtreme * 0.9, tag: `${tfCfg.htfLabel}布林下軌` },
      { price: lowLong, weight: wExtreme * 0.8, tag: tfCfg.farLowTag }
    ];

    let shortCluster = clusterLevelCandidates(resCands, price, 'short', tfCfg.band, tfCfg.entryStyle);
    let longCluster = clusterLevelCandidates(supCands, price, 'long', tfCfg.band, tfCfg.entryStyle);

    // 保底距離嚴格夾在當前掛單風格的 idealMin ~ idealMax 內，避免再次推太遠！
    const fallbackDistPct = Number(Math.max(
      tfCfg.band.idealMin,
      Math.min(tfCfg.band.idealMax, atrBasePct * tfCfg.fallbackMult)
    ).toFixed(2));
    if (!shortCluster) {
      shortCluster = {
        center: price * (1 + fallbackDistPct / 100),
        tags: [`${tfCfg.styleLabel}估算 +${fallbackDistPct.toFixed(1)}%`],
        weight: 1.8,
        distAbs: fallbackDistPct
      };
    }
    if (!longCluster) {
      longCluster = {
        center: price * (1 - fallbackDistPct / 100),
        tags: [`${tfCfg.styleLabel}估算 -${fallbackDistPct.toFixed(1)}%`],
        weight: 1.8,
        distAbs: fallbackDistPct
      };
    }

    // 決定「預約買空」與「預約買多」的順逆勢加權（體制感知＋情緒＋費率＋OI/多空比）
    let shortEdge = isRange ? 0 : (htfScore < 0 ? 2 : htfScore > 0 ? -1 : 0);
    let longEdge = isRange ? 0 : (htfScore > 0 ? 2 : htfScore < 0 ? -1 : 0);
    if (fngVal != null) {
      if (fngVal >= 72) shortEdge += 1;
      else if (fngVal <= 28) longEdge += 1;
    }
    if (fundingPct != null) {
      if (fundingPct >= 0.03) shortEdge += 1;
      if (fundingPct <= -0.02) longEdge += 1;
    }
    if (posData?.lsRatio != null) {
      if (posData.lsRatio >= 2.0) shortEdge += 1;
      else if (posData.lsRatio <= 0.65) longEdge += 1;
    }

    const buildOrder = (side, cluster, edgeScore) => {
      const isShort = side === 'short';
      const trig = roundTriggerPrice(cluster.center);
      const distPct = ((trig - price) / price) * 100;
      const distAbs = Math.abs(distPct);

      // 1) 合理止損價距（貼近實際波動，不被單次巨震嚇到無限拉寬）
      const slMovePct = Math.max(tfCfg.slMin, Math.min(tfCfg.slMax, atrBasePct * tfCfg.slBaseMult * (riskCfg.slMult / 1.5)));

      // 2) 體制自適應雙階止盈（TP1 穩健鎖利 / TP2 波段目標）
      const adj1 = isRange ? -0.10 : (isTrend ? 0.10 : 0.0);
      const adj2 = isRange ? -0.20 : (isTrend ? 0.15 : 0.0);
      const tp1RrTarget = Math.max(1.25, (Number(riskCfg.tp1Rr) || 1.40) + adj1);
      const tp2RrTarget = Math.max(tp1RrTarget + 0.40, (Number(riskCfg.tp2Rr) || 1.95) + adj2);

      // 預期可達波動上限（用真實近期振幅限制 TP1，解決「漲不到 TP 就拉回止損」）
      const tp1ExpCap = candleM.expectedSwingPct * (isRange ? 0.78 : 0.95);
      const tp2ExpCap = candleM.expectedSwingPct * (isRange ? 1.20 : 1.55);

      let tp1MovePct = Math.max(slMovePct * 1.25, 0.30, Math.min(slMovePct * tp1RrTarget, tp1ExpCap));
      // 嘗試將 TP1 對齊至第一道反彈目標（VWAP / Pivot P / 布林中軌），但必須高於最低 RR 與手續費門檻
      const innerRefs = [vwapRange, pivotP, bbMidS].filter(v => Number.isFinite(v) && v > 0);
      const validInnerDists = innerRefs
        .map(v => isShort ? ((trig - v) / trig) * 100 : ((v - trig) / trig) * 100)
        .filter(d => d >= Math.max(0.32, slMovePct * 1.22) && d <= tp1MovePct);
      if (validInnerDists.length) {
        tp1MovePct = Math.max(...validInnerDists);
      }

      let tp2MovePct = Math.max(tp1MovePct * 1.32, Math.min(slMovePct * tp2RrTarget, Math.max(tp1MovePct * 1.32, tp2ExpCap)));
      const outerRef = isShort ? (bbBase ? bbBase.lower * scale : pivotS1) : (bbBase ? bbBase.upper * scale : pivotR1);
      if (outerRef > 0) {
        const od = isShort ? ((trig - outerRef) / trig) * 100 : ((outerRef - trig) / trig) * 100;
        if (od >= tp1MovePct * 1.28 && od <= slMovePct * (tp2RrTarget + 0.35)) {
          tp2MovePct = od;
        }
      }

      // 3) 動態槓桿 + 防強平降檔
      let lev = riskCfg.baseLev;
      let levReason = '常規波動';
      if (edgeScore >= 2 && atrNormPct <= levFullAtr) {
        lev = riskCfg.maxLev;
        levReason = '順勢低波動';
      } else if (edgeScore <= -1 && !isRange) {
        lev = 5;
        levReason = '逆勢防禦降槓桿';
      } else if (atrNormPct >= levDropAtr) {
        lev = 5;
        levReason = `高波動降槓桿 (${tfCfg.longLabel} ATR ${atrBasePct.toFixed(1)}%)`;
      } else if (edgeScore < 2 && riskCfg.maxLev > riskCfg.baseLev) {
        levReason = isRange ? '震盪盤・保底' : '訊號/情緒未共振';
      }
      if (!EX_LEVERAGES.includes(lev)) lev = 5;

      const safeLev = computeSafePlanLeverage(lev, slMovePct, slRoiCapCfg);
      if (safeLev < lev) {
        lev = safeLev;
        levReason = `防強平降為 ${lev}x`;
      }

      // 4) 統一以夾值整數 ROI% 反推所有價位（確保卡片 % === 實際價格變動 %）
      const effSlCap = Math.max(8, Math.min(slRoiCapCfg, Math.floor(calcEstLiqPct(lev) * lev * 0.72)));
      const beRoi = lev * EX_FEE_RATE_SIDE * 2 * 100;
      const slRoiPct = Math.max(8, Math.min(effSlCap, Math.round(slMovePct * lev)));
      const minTp1Roi = Math.max(Math.ceil(beRoi * 3.0), Math.round(slRoiPct * 1.30));
      const tp1RoiPct = Math.max(minTp1Roi, Math.min(tpRoiCapCfg, Math.round(tp1MovePct * lev)));
      const tp2RoiPct = Math.max(tp1RoiPct + Math.max(6, Math.round(slRoiPct * 0.40)), Math.min(tpRoiCapCfg, Math.round(tp2MovePct * lev)));
      const tpRoiPct = activeTpMode === 'tp2' ? tp2RoiPct : tp1RoiPct;

      const mkP = roi => roundTriggerPrice(trig * (isShort ? (1 - roi / (lev * 100)) : (1 + roi / (lev * 100))));
      const slPrice = roundTriggerPrice(trig * (isShort ? (1 + slRoiPct / (lev * 100)) : (1 - slRoiPct / (lev * 100))));
      const tp1Price = mkP(tp1RoiPct);
      const tp2Price = mkP(tp2RoiPct);
      const tpPrice = activeTpMode === 'tp2' ? tp2Price : tp1Price;

      // 保本上移提醒（避免賺錢一段卻拉回打止損）
      let beTriggerRoiPct = Math.max(Math.ceil(beRoi * 2.0), Math.round(tp1RoiPct * 0.58));
      if (beTriggerRoiPct >= tp1RoiPct) beTriggerRoiPct = Math.max(Math.ceil(beRoi * 1.5), tp1RoiPct - 2);
      const beTriggerPrice = mkP(beTriggerRoiPct);
      const bePrice = mkP(beRoi * 1.1);

      const realRr = Number(((tpRoiPct - beRoi) / (slRoiPct + beRoi)).toFixed(2));
      const realRr1 = Number(((tp1RoiPct - beRoi) / (slRoiPct + beRoi)).toFixed(2));
      const realRr2 = Number(((tp2RoiPct - beRoi) / (slRoiPct + beRoi)).toFixed(2));
      const needWinRate = Math.round(((slRoiPct + beRoi) / (tpRoiPct + slRoiPct)) * 100);

      // 預估過夜成交機率（進場距離 ÷ 近期預期可達振幅）
      const reachRatio = distAbs / Math.max(0.4, candleM.expectedSwingPct);
      const fillProbLabel = reachRatio <= 0.48 ? '高（易成交）'
        : reachRatio <= 0.88 ? '中（過夜有機會）' : '偏低（需大波動）';

      // ===== 0～100 掛單推薦評分（5 維度・體制自適應） =====
      // 1) 趨勢／體制匹配 (0~26)
      const alignedHtf = (isShort && htfScore < 0) || (!isShort && htfScore > 0);
      const againstHtf = (isShort && htfScore > 0) || (!isShort && htfScore < 0);
      const alignedDI = (isShort && adxInfo.minusDI > adxInfo.plusDI) || (!isShort && adxInfo.plusDI > adxInfo.minusDI);
      let sTrend = isRange ? 18 : (alignedHtf ? 22 : againstHtf ? 5 : 13);
      if (isTrend && alignedDI) sTrend += 3;
      else if (isTrend && !alignedDI) sTrend -= 2;
      if (btcContext && symbol !== 'BTCUSDT') {
        const btcDir = Number.isFinite(btcContext.dirScore) ? btcContext.dirScore : 50;
        const btcSupports = (isShort && btcDir <= 42) || (!isShort && btcDir >= 58);
        const btcOpposes = (isShort && btcDir >= 66) || (!isShort && btcDir <= 34);
        if (btcSupports) sTrend += 2;
        else if (btcOpposes) sTrend -= 3;
      }
      sTrend = Math.max(0, Math.min(26, sTrend));

      // 2) 共振支撐壓力強度 (0~22)
      const sConf = Math.max(6, Math.min(22, Math.round(5 + (cluster.weight || 1.5) * 2.1)));

      // 3) 成交可達性 (0~20)
      const b = tfCfg.band;
      let sDist = (distAbs >= b.idealMin && distAbs <= b.idealMax) ? 14
        : (distAbs >= b.okMin && distAbs <= b.okMax) ? 10 : 5;
      if (reachRatio <= 0.48) sDist += 6;
      else if (reachRatio <= 0.88) sDist += 3;
      sDist = Math.max(0, Math.min(20, sDist));

      // 4) 情緒、資金費率與持倉比 (0~16)
      let sSent = 8;
      if (fundingPct != null) {
        if (isShort) { if (fundingPct >= 0.03) sSent += 3; else if (fundingPct <= -0.02) sSent -= 3; }
        else { if (fundingPct <= -0.02) sSent += 3; else if (fundingPct >= 0.03) sSent -= 3; }
      }
      if (fngVal != null) {
        if (isShort) { if (fngVal >= 72) sSent += 3; else if (fngVal <= 25) sSent -= 2; }
        else { if (fngVal <= 28) sSent += 3; else if (fngVal >= 75) sSent -= 2; }
      }
      if (posData?.lsRatio != null) {
        if (isShort) { if (posData.lsRatio >= 2.0) sSent += 2; else if (posData.lsRatio <= 0.65) sSent -= 2; }
        else { if (posData.lsRatio <= 0.65) sSent += 2; else if (posData.lsRatio >= 2.0) sSent -= 2; }
      }
      sSent = Math.max(0, Math.min(16, sSent));

      // 5) TP 品質、量能背離與即時動能確認 (0~16)
      let sQual = realRr1 >= 1.25 ? 8 : realRr1 >= 1.05 ? 6 : 3;
      if (spotDirScore != null && Number.isFinite(spotDirScore)) {
        const spotAligned = (isShort && spotDirScore <= 42) || (!isShort && spotDirScore >= 58);
        const spotOpposite = (isShort && spotDirScore >= 66) || (!isShort && spotDirScore <= 34);
        sQual += spotAligned ? 4 : spotOpposite ? 0 : 2;
      } else {
        sQual += 2;
      }
      if ((isShort && (rsiDiv === 'bear' || obvInfo.divergence === 'bear' || candleM.wickRejection === 'bear')) ||
          (!isShort && (rsiDiv === 'bull' || obvInfo.divergence === 'bull' || candleM.wickRejection === 'bull'))) {
        sQual += 4;
      } else if ((isShort && obvInfo.bias === 'down') || (!isShort && obvInfo.bias === 'up')) {
        sQual += 2;
      }
      sQual = Math.max(0, Math.min(16, sQual));

      const scoreParts = { trend: sTrend, confluence: sConf, distance: sDist, sentiment: sSent, rrMomentum: sQual };
      const planScore = Math.max(5, Math.min(98, sTrend + sConf + sDist + sSent + sQual));
      const graded = gradeFromPlanScore(planScore);

      const reasons = [];
      reasons.push(`共振區：${cluster.tags.slice(0, 3).join(' ＋ ')}`);
      if (isRange) {
        reasons.push(`${adxInfo.regimeLabel}（ADX ${adxInfo.adx}），宜高拋低吸並優先用 TP1 鎖利`);
      } else if (isShort) {
        if (htfScore < 0) reasons.push(`${tfCfg.htfLabel} 趨勢偏空，反彈壓力區預約買空較順勢`);
        else if (htfScore > 0) reasons.push(`${tfCfg.htfLabel} 偏多，屬高檔短空防守單，建議輕倉`);
      } else {
        if (htfScore > 0) reasons.push(`${tfCfg.htfLabel} 趨勢偏多，拉回支撐區預約買多較順勢`);
        else if (htfScore < 0) reasons.push(`${tfCfg.htfLabel} 偏空，屬跌深反彈單，建議用 TP1 快鎖利`);
      }
      if (rsiDiv === (isShort ? 'bear' : 'bull')) reasons.push(`偵測到 RSI ${isShort ? '頂' : '底'}背離輔助確認`);
      else if (obvInfo.divergence === (isShort ? 'bear' : 'bull')) reasons.push(`量能 OBV 出現${isShort ? '頂' : '底'}背離警示`);
      else if (fundingPct != null && ((isShort && fundingPct >= 0.03) || (!isShort && fundingPct <= -0.02))) {
        reasons.push(`資金費率 ${fundingPct.toFixed(3)}% 擁擠，有利${isShort ? '回落' : '反彈'}`);
      } else if (posData?.lsRatio != null && ((isShort && posData.lsRatio >= 2.0) || (!isShort && posData.lsRatio <= 0.65))) {
        reasons.push(`散戶多空比 ${posData.lsRatio} 偏極端，留意反向洗盤`);
      }

      const existing = settings.ex.dryRun
        ? state.ex.simPositions[symbol]
        : state.ex.realPositions.find(p => p.symbol === symbol);
      let existingWarning = '';
      if (existing) {
        const curDir = existing.side === 'long' ? '多單' : '空單';
        existingWarning = existing.side !== side
          ? `⚠️ 目前已有 ${ticker} ${curDir}，此為反向掛單，若觸發前未平倉可能會衝突。`
          : `目前已有 ${ticker} 同向 ${curDir}，若掛此單觸發後將變成加倉。`;
      }

      return {
        id: `${symbol}_${side}`,
        symbol, ticker, side,
        title: isShort ? `漲到 ${formatExPrice(trig)} 預約買空` : `跌到 ${formatExPrice(trig)} 預約買多`,
        priority: graded.priority,
        priorityLabel: graded.label,
        grade: graded.grade,
        planScore,
        scoreParts,
        triggerPrice: trig,
        distPct: Number(distPct.toFixed(2)),
        fillProbLabel,
        leverage: lev,
        levReason,
        margin: 0, marginPct: 0, allocRole: '',
        tpPrice, tp1Price, tp2Price, slPrice,
        tpRoiPct, tp1RoiPct, tp2RoiPct, slRoiPct, activeTpMode,
        beTriggerRoiPct, beTriggerPrice, bePrice,
        rr: Number((tpRoiPct / slRoiPct).toFixed(2)),
        realRr, realRr1, realRr2, needWinRate,
        estProfit: 0, estLoss: 0,
        confluenceCount: cluster.tags.length,
        reasons: reasons.slice(0, 3),
        existingWarning,
        _edgeScore: edgeScore
      };
    };

    const orders = [
      buildOrder('short', shortCluster, shortEdge),
      buildOrder('long', longCluster, longEdge)
    ].sort((a, b) => (b.planScore - a.planScore) || (b._edgeScore - a._edgeScore) || (b.confluenceCount - a.confluenceCount));

    return {
      symbol, ticker, price, htfTrend,
      regime: adxInfo.regime, regimeLabel: adxInfo.regimeLabel, adx: adxInfo.adx,
      expectedSwingPct: candleM.expectedSwingPct,
      compressionLabel: candleM.compressionLabel,
      tfMode, tfPairLabel: tfCfg.pairLabel, rangeLabel: tfCfg.rangeLabel,
      entryStyle: tfCfg.entryStyle, styleLabel: tfCfg.styleLabel,
      lowRange: lowShort, highRange: highShort,
      low48h: lowShort, high48h: highShort,
      low5d: lowLong, high5d: highLong,
      vwapRange, vwap48h: vwapRange,
      atrBasePct, atr4hPct: atrBasePct, volRatio: candleM.volRatio,
      fundingRate: fundingPct,
      oiChangePct: posData?.oiChangePct ?? null,
      lsRatio: posData?.lsRatio ?? null,
      rangeNote: candleM.compressionLabel + (candleM.volRatio >= 1.35 ? '・放量' : candleM.volRatio <= 0.7 ? '・縮量' : ''),
      orders
    };
  }

  function allocatePlannedOrderCapital(plannedGroups, balance, riskCfg) {
    if (!plannedGroups.length) {
      return { totalPlanAllocated: 0, planReserveCash: Math.max(0, balance || 0), planRanking: [] };
    }
    const maxBudget = balance >= 10000 ? Math.floor(balance * riskCfg.maxTotalPct) : 0;
    const singleCap = balance >= 10000 ? Math.floor(balance * riskCfg.singleCapPct) : 0;
    const defRef = balance >= 10000 ? Math.max(10000, Math.floor(singleCap * 0.45)) : 0;

    // 1. 先從每個幣種挑出評分最高的 1 張主力單，避免同幣同時押多空
    const bestPerCoin = [];
    plannedGroups.forEach((pg, gIdx) => {
      if (!pg.orders || !pg.orders.length) return;
      bestPerCoin.push({ gIdx, oIdx: 0, o: pg.orders[0] });
    });
    bestPerCoin.sort((a, b) => (b.o.planScore - a.o.planScore) || (b.o.realRr - a.o.realRr));

    // 2. 嚴格在 maxTotalPct 內依評分加權分配首批投注資金（預設只配 >= 55 分）
    const eligible = bestPerCoin.filter(x => x.o.planScore >= 55);
    let totalPlanAllocated = 0;
    const pickedSet = new Set();

    if (maxBudget >= 10000 && eligible.length > 0) {
      const weights = eligible.map(x => Math.max(8, x.o.planScore - 42));
      const wSum = weights.reduce((s, w) => s + w, 0);
      eligible.forEach((entry, idx) => {
        const share = maxBudget * (weights[idx] / wSum);
        const capped = Math.min(share, singleCap);
        let m = roundCleanMargin(capped);
        if (m < 10000 && maxBudget - totalPlanAllocated >= 10000) m = 10000;
        if (totalPlanAllocated + m > maxBudget) m = roundCleanMargin(maxBudget - totalPlanAllocated);
        if (m >= 10000 && totalPlanAllocated + m <= balance) {
          entry.o.margin = m;
          entry.o.allocRole = idx === 0 ? '首選投注' : idx === 1 ? '次選分批' : '第三分批';
          totalPlanAllocated += m;
          pickedSet.add(entry.o);
        }
      });
    }

    // 3. 補齊參考本金與手續費損益預估
    plannedGroups.forEach(pg => pg.orders.forEach(o => {
      if (!pickedSet.has(o)) {
        const refM = balance >= 10000
          ? Math.max(10000, Math.min(balance, roundCleanMargin(o.priority === 'defensive' ? defRef : singleCap * 0.6) || 10000))
          : 0;
        o.margin = refM;
        o.allocRole = o.planScore >= 55 ? '候補參考' : '低分・建議觀望';
      }
      o.marginPct = balance > 0 ? Math.round((o.margin / balance) * 1000) / 10 : 0;
      const fm = calcFeeMeta(o.margin, o.leverage, o.tpRoiPct, o.slRoiPct);
      o.estFee = fm.roundTripFee;
      o.estFeePct = fm.breakEvenRoi;
      o.suggestMinTpRoi = fm.suggestMinTpRoi;
      o.estProfit = fm.grossTpProfit;
      o.estNetProfit = fm.netTpProfit;
      o.estNetTpRoi = fm.netTpRoi;
      o.estLoss = fm.grossSlLoss;
      o.estNetLoss = fm.netSlLoss;
    }));

    const planRanking = bestPerCoin.map((entry, idx) => {
      const o = entry.o;
      return {
        rank: idx + 1,
        gIdx: entry.gIdx,
        oIdx: entry.oIdx,
        symbol: o.symbol,
        ticker: o.ticker,
        side: o.side,
        title: o.title,
        planScore: o.planScore,
        grade: o.grade,
        priorityLabel: o.priorityLabel,
        allocRole: o.allocRole,
        inPlanBudget: pickedSet.has(o),
        margin: o.margin,
        marginPct: o.marginPct,
        leverage: o.leverage,
        tpRoiPct: o.tpRoiPct,
        slRoiPct: o.slRoiPct,
        distPct: o.distPct,
        fillProbLabel: o.fillProbLabel,
        estNetProfit: o.estNetProfit,
        estNetLoss: o.estNetLoss,
        realRr: o.realRr
      };
    });

    return {
      totalPlanAllocated,
      planReserveCash: Math.max(0, (balance || 0) - totalPlanAllocated),
      planRanking
    };
  }

  function findPlanTriggerInput() {
    const idCandidates = [
      'exTrigger', 'exTriggerPrice', 'exPlanPrice', 'exLimitPrice', 'exOrderPrice', 'exEntryPrice'
    ];
    for (const id of idCandidates) {
      const el = document.getElementById(id);
      if (el && isVisible(el)) return el;
    }
    const excludeIds = new Set(['exMargin', 'exTp', 'exSl', 'exTpRoi', 'exSlRoi']);
    const inputs = Array.from(document.querySelectorAll('input'))
      .filter(el => !inPanel(el) && isVisible(el) && !excludeIds.has(el.id) &&
        el.type !== 'hidden' && el.type !== 'checkbox' && el.type !== 'radio');
    return inputs.find(el => {
      const ph = (el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('aria-label') || '');
      if (/觸發|委託|目標價|掛單|限價/.test(ph)) return true;
      const box = el.closest('label') || el.parentElement;
      const lbl = box ? norm(box.textContent || '') : '';
      return lbl.length > 0 && lbl.length <= 36 && /觸發價|委託價|目標價|掛單價|限價/.test(lbl);
    }) || null;
  }

  async function fillPlannedOrderToGame(order) {
    if (!order || state.ex.busy) return;
    if (!isOnExchangePage()) {
      const okEnter = await enterExchange();
      if (!okEnter) return;
    }

    const dirLabel = order.side === 'long' ? '開多' : '開空';
    const orderMargin = order.margin >= 10000 ? order.margin : calcOrderMargin();
    const planFm = calcFeeMeta(orderMargin, order.leverage, order.tpRoiPct || 0, order.slRoiPct || 0);
    const customLevNote = EX_LEVERAGES.includes(order.leverage) && ![5, 10, 20, 25, 50, 100].includes(order.leverage)
      ? `\n※ 遊戲無預設 ${order.leverage}x 晶片，將嘗試點「✎」自動輸入（若跳提示框請填 ${order.leverage}）。` : '';
    if (!settings.ex.planSingleConfirm) {
      const okProceed = window.confirm(
        `【自動帶入遊戲「計劃委託」確認】\n\n` +
        `• 幣種：${order.symbol}（${dirLabel}・計劃委託）\n` +
        `• 觸發價：${formatExPrice(order.triggerPrice)}（距現價 ${order.distPct >= 0 ? '+' : ''}${order.distPct}%）\n` +
        `• 本金：${formatNumber(orderMargin)} 楓幣 ｜ 槓桿：${order.leverage}x\n` +
        `• 預估手續費：開倉 ~${formatNumber(planFm.openFee)} ／ 來回 ~${formatNumber(planFm.roundTripFee)}（${planFm.breakEvenRoi}%本金）\n` +
        `• 回本與建議：帳面 ≥ +${planFm.breakEvenRoi}% 打平｜建議 ≥ +${planFm.suggestMinTpRoi}% 平倉才算賺\n` +
        `• 止盈價：${order.tpPrice ? `${formatExPrice(order.tpPrice)}（+${order.tpRoiPct}%｜扣費淨賺約 +${formatNumber(planFm.netTpProfit)}）` : '未設'}\n` +
        `• 止損價：${order.slPrice ? `${formatExPrice(order.slPrice)}（-${order.slRoiPct}%｜含費總虧約 -${formatNumber(planFm.netSlLoss)}）` : '不設止損（扛到爆倉=本金歸零）'}${customLevNote}\n\n` +
        `確定自動切換並填入遊戲表單嗎？（送出前會再請你確認一次）`
      );
      if (!okProceed) return;
    }

    state.ex.busy = true;
    renderExchangeAnalysis();
    renderExchangeDegen();
    updateFooterUI();
    try {
      await ensureExchangeSymbol(order.symbol, 700);

      const beforeOrderBadge = state.ex.orderBadge || 0;

      // 2. 切換 開多 / 開空 與「計劃委託」分頁，並等待 #exTrigger 出現
      const dirTab = findClickableByText((t, el) => t === dirLabel && el.id !== 'exGo');
      if (dirTab) { exClickSafe(dirTab); await humanDelay(240, 400); }
      const openDrwForPlan = findOrdersDrawer();
      const planTab = findClickableByText((t, el) => t === '計劃委託' && (!openDrwForPlan || !openDrwForPlan.contains(el)));
      if (!planTab) throw new Error('找不到「計劃委託」分頁鈕');
      exClickSafe(planTab);
      const trigInput = await waitFor(() => {
        const direct = document.getElementById('exTrigger');
        if (direct && isVisible(direct)) return direct;
        return findPlanTriggerInput();
      }, 2800);
      await humanDelay(220, 380);

      // 3. 填入觸發價（直連 #exTrigger，優先填好讓遊戲正確試算強平價）
      if (trigInput) {
        setInputValue(trigInput, order.triggerPrice);
        await humanDelay(200, 340);
      }

      // 4. 選擇槓桿（快捷晶片 5~100x，75x 自動嘗試 #exLevEdit）
      await selectGameLeverage(order.leverage);

      // 5. 填入本金（#exMargin）
      const marginInput = document.getElementById('exMargin');
      if (marginInput) {
        setInputValue(marginInput, Math.max(10000, Math.floor(orderMargin)));
        await humanDelay(200, 340);
      }

      // 6. 展開止盈止損並填入價格（#exTp / #exSl），清空 ROI 避免互相覆蓋
      let tpEl = document.getElementById('exTp');
      let slEl = document.getElementById('exSl');
      if ((!tpEl || !isVisible(tpEl)) && document.getElementById('exTpslToggle')) {
        exClickSafe(document.getElementById('exTpslToggle'));
        await humanDelay(240, 400);
        tpEl = document.getElementById('exTp');
        slEl = document.getElementById('exSl');
      }
      const tpRoiEl = document.getElementById('exTpRoi');
      const slRoiEl = document.getElementById('exSlRoi');
      if (tpRoiEl && tpRoiEl.value) setInputValue(tpRoiEl, '');
      if (slRoiEl && slRoiEl.value) setInputValue(slRoiEl, '');
      if (tpEl) setInputValue(tpEl, order.tpPrice > 0 ? order.tpPrice : '');
      if (slEl) setInputValue(slEl, order.slPrice > 0 ? order.slPrice : '');
      await humanDelay(260, 420);

      if (!trigInput) {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(String(order.triggerPrice)).catch(() => {});
        }
        state.ex.analysis.planNotice =
          `已自動填好 ${order.symbol}（${dirLabel}・${order.leverage}x・本金 ${formatNumber(orderMargin)}・止盈 ${order.tpPrice}・止損 ${order.slPrice}）。` +
          `未偵測到可見的 #exTrigger 欄位，請手動貼上觸發價 ${order.triggerPrice}（已複製）後送出。`;
        addLog(state.ex.analysis.planNotice);
        setStatus(`請手動貼上觸發價 ${order.triggerPrice}（已複製）`);
        window.alert(state.ex.analysis.planNotice);
        return;
      }

      // 讀取遊戲即時試算的手續費與預估強平價（#exFee / #exEstLiq）
      const estLiqTxt = norm(document.getElementById('exEstLiq')?.textContent || '') || '—';
      const estFeeTxt = norm(document.getElementById('exFee')?.textContent || '') || '—';
      const goBtn = document.getElementById('exGo');
      const goLabel = goBtn ? norm(goBtn.textContent) : '';

      const submitNow = window.confirm(
        `已全部填妥 ${order.symbol} 計劃委託表單：\n` +
        `• 按鈕狀態：${goLabel || dirLabel}｜觸發價：${order.triggerPrice} (#${trigInput.id || 'exTrigger'})\n` +
        `• 本金：${formatNumber(orderMargin)} 楓幣 ｜ 槓桿：${order.leverage}x\n` +
        `• 止盈價 (${order.activeTpMode === 'tp2' ? 'TP2波段' : 'TP1鎖利'})：${order.tpPrice > 0 ? `${order.tpPrice} (+${order.tpRoiPct}%)` : '未設'} ｜ 止損價：${order.slPrice > 0 ? `${order.slPrice} (-${order.slRoiPct}%)` : '無（爆倉歸零）'}\n` +
        (order.beTriggerPrice ? `• 保本提醒：到 ${order.beTriggerPrice} (+${order.beTriggerRoiPct}%) 可將 SL 拉至 ${order.bePrice} 保本\n` : '') +
        `• 預估手續費：${estFeeTxt}（來回估 ~${formatNumber(planFm.roundTripFee)}｜回本 ≥ +${planFm.breakEvenRoi}%）\n` +
        `• 回本門檻：+${planFm.breakEvenRoi}% ｜ 建議平倉 ≥ +${planFm.suggestMinTpRoi}%\n` +
        `• 扣費淨賺參考：${order.tpPrice > 0 ? `止盈淨 +${formatNumber(planFm.netTpProfit)}` : '止盈未設'} ｜ 強平參考：${estLiqTxt}${customLevNote}\n\n` +
        `按「確定」立即送出委託；按「取消」保留表單供你自行檢查。`
      );
      if (submitNow) {
        if (!goBtn || !isVisible(goBtn)) throw new Error('找不到送出按鈕 #exGo');
        const expectedRe = order.side === 'long' ? /計劃開多|開多|多單|看漲/ : /計劃開空|開空|空單|看跌/;
        const oppositeRe = order.side === 'long' ? /計劃開空|開空|空單|看跌/ : /計劃開多|開多|多單|看漲/;
        if (!expectedRe.test(goLabel)) {
          if (oppositeRe.test(goLabel)) {
            throw new Error(`方向保護攔截：預期「計劃${dirLabel}」，但 #exGo 顯示「${goLabel}」`);
          }
          addLog(`提醒：#exGo 顯示「${goLabel}」，仍嘗試依當前計劃委託送出。`);
        }
        exClickSafe(goBtn);
        await humanDelay(450, 780);
        const cf = await waitFor(() => findClickableByText(t => /^(確認委託|確認計劃|確認掛單|確認開倉|確認下單|確認|確定)$/.test(t)), 1500);
        if (cf) { exClickSafe(cf); await humanDelay(450, 800); }

        // 驗證委託是否成功登記（訂單徽章數增加，或觸發價輸入框被清空）
        const verified = await waitFor(() => {
          readExchangeSnapshot();
          if ((state.ex.orderBadge || 0) > beforeOrderBadge) return 'badge';
          const curTrig = norm(document.getElementById('exTrigger')?.value || '');
          if (!curTrig) return 'cleared';
          return null;
        }, 3500);

        readExchangeSnapshot();
        if (verified) {
          addLog(`已送出並確認計劃委託：${order.symbol} ${dirLabel} 觸發價 ${order.triggerPrice}（TP ${order.tpPrice} / SL ${order.slPrice}，目前訂單 ${state.ex.orderBadge} 筆）。`);
          setStatus(`已送出 ${order.ticker} 計劃委託 @ ${order.triggerPrice}`);
        } else {
          addLog(`已點擊 #exGo（${goLabel}），但尚未確認訂單數增加，請點遊戲「訂單」確認是否掛單成功。`);
          setStatus(`已送出 ${order.ticker} 委託（請核對訂單列表）`);
        }
      } else {
        addLog(`已填入 ${order.symbol} 計劃委託表單，保留供手動確認送出。`);
        setStatus(`已填好 ${order.ticker} 計劃委託表單`);
      }
    } catch (err) {
      addLog(`填入計劃委託失敗：${err.message}`);
      setStatus(`計劃委託失敗：${err.message}`);
      window.alert(`填入計劃委託未完成：${err.message}`);
    } finally {
      state.ex.busy = false;
      renderExchangeAnalysis();
      renderExchangeDegen();
      renderExchangeDash();
      updateFooterUI();
    }
  }

  function buildAnalysisSummaryText() {
    const an = state.ex.analysis;
    if (!an.items.length && !an.plannedOrders.length) return '';
    const riskLabel = EX_RISK_PROFILES[settings.ex.riskProfile]?.label || '穩健';
    const lines = [
      `【交易所三幣量化報告 v${VERSION}】週期：${settings.ex.analysisTimeframe}｜掛單距離：${settings.ex.planEntryStyle === 'deep' ? '深水接針' : settings.ex.planEntryStyle === 'balanced' ? '標準波段' : '貼近快成交'}｜預設止盈：${settings.ex.planTpMode === 'tp2' ? 'TP2波段' : 'TP1鎖利'}｜風險偏好：${riskLabel}｜資料源：${an.sourceLabel}`,
      `評分統一標準：0～100（越接近 100 越建議操作，買多／買空皆同；越接近 0 越不建議／觀望）`,
      `可用餘額：${formatNumber(an.balanceSnapshot)} 楓幣｜即時建議總投入：${formatNumber(an.totalAllocated)} 楓幣｜保留備用金：${formatNumber(an.reserveCash)} 楓幣`
    ];
    if (an.macro.fngValue != null || an.macro.avgFundingPct != null) {
      const mParts = [];
      if (an.macro.fngValue != null) mParts.push(`恐慌與貪婪指數=${an.macro.fngValue}(${an.macro.fngLabel}${an.macro.fngPrev != null ? `，昨${an.macro.fngPrev}` : ''})`);
      if (an.macro.avgFundingPct != null) mParts.push(`三幣平均資金費率=${an.macro.avgFundingPct >= 0 ? '+' : ''}${an.macro.avgFundingPct.toFixed(4)}%(${an.macro.fundingBias})`);
      lines.push(`市場動態：${mParts.join('｜')}`);
    }
    lines.push('');

    if (an.items.length) {
      lines.push('=== A1. 現價即時建議 ===');
      an.items.forEach(it => {
        lines.push(`■ ${it.ticker}（現價 ${formatExPrice(it.price)}）→ ${it.actionLabel}（推薦評分 ${it.score}/100）`);
        if (it.action !== 'wait') {
          const fm = calcFeeMeta(it.margin || calcOrderMargin(), it.leverage, it.tpPct, it.slPct);
          lines.push(`  建議投入：${formatNumber(it.margin)} 楓幣（佔比 ${it.marginPct}%）｜槓桿：${it.leverage}x`);
          lines.push(`  手續費：來回約 ${formatNumber(fm.roundTripFee)}（${fm.breakEvenRoi}%本金）｜回本門檻 +${fm.breakEvenRoi}%｜建議平倉 ≥ +${fm.suggestMinTpRoi}%`);
          lines.push(`  止盈：+${it.tpPct}%（約 ${formatExPrice(it.tpPrice)}，扣費淨賺約 +${formatNumber(fm.netTpProfit)}）`);
          lines.push(`  止損：-${it.slPct}%（約 ${formatExPrice(it.slPrice)}，含費最多虧 -${formatNumber(fm.netSlLoss)}）`);
        }
        lines.push(`  理由：${it.reasonLines.join('；')}`);
        if (it.metrics.rsi != null) {
          lines.push(`  技術數據：體制=${it.metrics.regimeLabel || '—'}(ADX ${it.metrics.adx ?? '—'})｜RSI=${it.metrics.rsi.toFixed(1)}｜大週期=${it.metrics.htfTrend}｜波動ATR=${it.metrics.atrPct.toFixed(2)}%｜預期振幅=${it.metrics.expectedSwingPct ?? '—'}%｜支撐=${formatExPrice(it.supportPrice)}｜壓力=${formatExPrice(it.resistPrice)}`);
        }
        if (it.existingAdvice) lines.push(`  現有持倉提示：${it.existingAdvice}`);
        lines.push('');
      });
    }

    if (an.plannedOrders.length) {
      lines.push(`=== A2. 推薦的計畫委託（週期 ${settings.ex.analysisTimeframe}｜總預算 ${formatNumber(an.totalPlanAllocated)}｜保留 ${formatNumber(an.planReserveCash)}） ===`);
      if (an.planRanking && an.planRanking.length) {
        lines.push('【資金優先投注排行】' + an.planRanking.map(r => `#${r.rank} ${r.ticker}${r.side === 'short' ? '空' : '多'}(${r.planScore}分/${r.grade}・${r.inPlanBudget ? `${r.marginPct}%` : r.allocRole})`).join(' → '));
      }
      an.plannedOrders.forEach(pg => {
        const hLabel = pg.tfMode === '4h' ? '1d趨勢' : pg.tfMode === '15m' ? '1h趨勢' : '4h趨勢';
        const rLabel = pg.rangeLabel || '區間';
        lines.push(`● ${pg.ticker}（現價 ${formatExPrice(pg.price)}｜${hLabel}=${pg.htfTrend}｜${rLabel}=${formatExPrice(pg.lowRange ?? pg.low48h)}~${formatExPrice(pg.highRange ?? pg.high48h)}｜${pg.rangeNote}）`);
        pg.orders.forEach(o => {
          const pfm = calcFeeMeta(o.margin || calcOrderMargin(), o.leverage, o.tpRoiPct, o.slRoiPct);
          lines.push(`  - [${o.planScore}分・${o.priorityLabel}・${o.allocRole || ''}] ${o.title}（距現價 ${o.distPct >= 0 ? '+' : ''}${o.distPct}%・成交率:${o.fillProbLabel || '—'}）｜本金 ${formatNumber(o.margin)}(${o.marginPct}%)｜${o.leverage}x｜TP1 ${formatExPrice(o.tp1Price ?? o.tpPrice)}(+${o.tp1RoiPct ?? o.tpRoiPct}%/RR1:${o.realRr1 ?? o.realRr})｜TP2 ${formatExPrice(o.tp2Price ?? o.tpPrice)}(+${o.tp2RoiPct ?? o.tpRoiPct}%)｜SL ${formatExPrice(o.slPrice)}(-${o.slRoiPct}%/含費-${formatNumber(pfm.netSlLoss)})｜保本觸發 ${formatExPrice(o.beTriggerPrice)}｜打平勝率 ${o.needWinRate ?? '—'}%`);
          lines.push(`    依據：${o.reasons.join('；')}`);
        });
      });
      lines.push('');
    }
    return lines.join('\n');
  }

  async function runPlanBAiAnalysis() {
    const an = state.ex.analysis;
    const key = (settings.ex.geminiApiKey || '').trim();
    if (!key) {
      an.aiError = '尚未填入 Gemini API Key，請先於下方展開設定填入後再執行。';
      renderExchangeAnalysis();
      return false;
    }
    if (!an.items.length) {
      await runExchangeAnalysis(false);
      if (!an.items.length) return false;
    }

    an.aiLoading = true;
    an.aiError = '';
    an.aiSources = [];
    renderExchangeAnalysis();
    setStatus(settings.ex.geminiUseSearch ? '方案 B：正在聯網查詢美股/新聞並做 A+B 綜合研判…' : '方案 B：正在呼叫 Gemini AI 進行 A+B 綜合研判…');

    const model = EX_LEGACY_MODEL_MAP[settings.ex.geminiModel] || settings.ex.geminiModel || 'gemini-4-hydrogen';
    const summaryText = buildAnalysisSummaryText();
    const prompt = [
      '你是一位專門協助新手的合約交易顧問。使用者只熟悉「買多、買空、止盈、止損、計畫委託（預約到價自動買）」，平時無法長時間看盤。請用白話、直接、有條理的繁體中文回覆（控制在 480 字以內）。',
      '以下是程式（方案 A）剛計算出的 BTC、ETH、SOL 多日盤勢、情緒/費率、現價建議與推薦的計畫委託：',
      '',
      summaryText,
      '',
      settings.ex.geminiUseSearch
        ? '請善用聯網搜尋快速確認近 2 天美股（那斯達克/標普）、聯準會/總經大事與 BTC/ETH/SOL 最新重大消息，並結合上方量化數據做「方案 A+B 雙重覆核」。'
        : '請綜合上方量化數據做「方案 A+B 雙重覆核」。',
      '請依序輸出：',
      '1. 【市場與美股氣氛】近 2 天加密與外部市場重點一句話總結。',
      '2. 【最推薦的計畫委託】參考「資金優先投注排行」與評分，點名最值得先投部分資金的 1~2 張預約單（含觸發價、建議比例與止盈止損覆核）。',
      '3. 【現價與持倉提醒】現價要不要立刻動手？若已有持倉給出簡單處理建議。',
      '4. 【避雷提醒】提醒最需要注意的風險事件或止損紀律。'
    ].join('\n');

    const callGemini = async useSearch => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: useSearch ? 1.0 : 0.4, maxOutputTokens: 1200 }
      };
      if (useSearch) body.tools = [{ google_search: {} }];
      const res = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data?.error?.message || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return data;
    };

    try {
      let data;
      try {
        data = await callGemini(!!settings.ex.geminiUseSearch);
      } catch (err) {
        if (settings.ex.geminiUseSearch && /tool|search|unsupported|invalid/i.test(err.message || '')) {
          addLog('此模型/專案不支援聯網搜尋工具，改用純數據覆核模式重試…');
          data = await callGemini(false);
        } else {
          throw err;
        }
      }
      const cand = data?.candidates?.[0];
      const parts = cand?.content?.parts || [];
      const text = parts.map(p => p.text || '').join('').trim();
      if (!text) throw new Error('模型回傳空白內容');

      const chunks = cand?.groundingMetadata?.groundingChunks || [];
      const sources = [];
      const seenUris = new Set();
      chunks.forEach(ch => {
        const web = ch?.web;
        if (web?.uri && !seenUris.has(web.uri)) {
          seenUris.add(web.uri);
          sources.push({ title: web.title || web.uri, uri: web.uri });
        }
      });

      an.aiReport = text;
      an.aiSources = sources.slice(0, 6);
      an.aiUpdatedAt = Date.now();
      an.aiModelUsed = model;
      an.aiError = '';
      addLog(`方案 B（${model}${sources.length ? '・含聯網搜尋' : ''}）A+B 綜合分析完成。`);
      setStatus('方案 A+B 綜合分析完成');
      return true;
    } catch (err) {
      const msg = err?.message || String(err);
      an.aiError = /Failed to fetch|NetworkError|Load failed/i.test(msg)
        ? `連線 Gemini 失敗（可能是網路或網站安全策略限制外部 API 連線：${msg}）。可改點「複製摘要」直接貼給 AI。`
        : `Gemini API 錯誤：${msg}`;
      addLog(`方案 B 分析失敗：${msg}`);
      setStatus('方案 B 呼叫失敗（方案 A 報告仍可照常使用）');
      return false;
    } finally {
      an.aiLoading = false;
      renderExchangeAnalysis();
      updateFooterUI();
    }
  }

  async function runExchangeAnalysis(allowAutoAi = true) {
    const an = state.ex.analysis;
    if (an.loading) return;

    an.loading = true;
    an.error = '';
    an.planNotice = '';
    renderExchangeAnalysis();
    updateFooterUI();
    setStatus('方案 A：正在拉取多日 K 線、市場情緒與資金費率…');

    try {
      readExchangeSnapshot();
      const symbols = state.ex.availableSymbols.length
        ? state.ex.availableSymbols.map(s => s.code)
        : EX_DEFAULT_SYMBOLS.slice();
      const riskCfg = EX_RISK_PROFILES[settings.ex.riskProfile] || EX_RISK_PROFILES.balanced;
      const tf = settings.ex.analysisTimeframe || '15m';
      const htf = tf === '15m' ? '1h' : tf === '1h' ? '4h' : '1d';

      const gamePrices = {};
      if (state.ex.symbol && state.ex.price) {
        gamePrices[state.ex.symbol] = state.ex.price;
      }

      // 同步拉取市場情緒、資金費率與選填合約持倉比（OI變化／散戶多空比；失敗自動略過）
      const macroPromise = Promise.all([
        fetchFearAndGreed(),
        Promise.all(symbols.map(async sym => ({ sym, rate: await fetchFundingRate(sym) }))),
        Promise.all(symbols.map(async sym => ({ sym, pos: await fetchFuturesPositioning(sym) })))
      ]).then(([fng, rateArr, posArr]) => {
        const fundingMap = {};
        const positioningMap = {};
        const validRates = [];
        rateArr.forEach(x => {
          if (x.rate != null) { fundingMap[x.sym] = x.rate; validRates.push(x.rate); }
        });
        posArr.forEach(x => {
          if (x.pos) positioningMap[x.sym] = x.pos;
        });
        const avgFunding = validRates.length
          ? validRates.reduce((s, v) => s + v, 0) / validRates.length : null;
        let bias = '';
        if (avgFunding != null) {
          bias = avgFunding >= 0.03 ? '多頭擁擠' : avgFunding <= -0.02 ? '空頭擁擠' : '多空均衡';
        }
        return {
          fngValue: fng ? fng.value : null,
          fngPrev: fng ? fng.prev : null,
          fngLabel: fng ? fng.label : '',
          avgFundingPct: avgFunding,
          fundingBias: bias,
          fundingMap,
          positioningMap,
          updatedAt: Date.now()
        };
      }).catch(() => ({
        fngValue: null, fngPrev: null, fngLabel: '',
        avgFundingPct: null, fundingBias: '', fundingMap: {}, positioningMap: {}, updatedAt: 0
      }));

      const items = [];
      const plannedOrders = [];
      let usedSource = '';
      let publicFailed = false;

      const baseLimit = tf === '15m' ? 96 : tf === '4h' ? 90 : 120;
      const htfLimit = htf === '1d' ? 45 : htf === '4h' ? 60 : 120;

      let fList = null;
      let macro = null;
      try {
        [fList, macro] = await Promise.all([
          Promise.all(symbols.map(async sym => {
            const [pRes, hRes] = await Promise.all([
              fetchPublicKlines(sym, tf, baseLimit),
              fetchPublicKlines(sym, htf, htfLimit).catch(() => null)
            ]);
            return { sym, pRes, hRes };
          })),
          macroPromise
        ]);
        an.macro = macro;
      } catch (err) {
        publicFailed = true;
        an.macro = await macroPromise;
        addLog(`公開即時 K 線連線失敗（${err.message}），切換為遊戲盤面備援分析…`);
      }

      // 網路抓取與指標計算分離：避免程式內部例外被誤判為斷線而混入重複的備援卡片
      if (!publicFailed && Array.isArray(fList) && fList.length) {
        const entryStyle = settings.ex.planEntryStyle || 'close';
        // 先計算 BTC 領頭羊體制與方向（dirScore），供 ETH / SOL 連動校正
        let btcContext = null;
        const btcEntry = fList.find(x => x.sym === 'BTCUSDT');
        if (btcEntry) {
          const btcSpot = analyzeSymbolFromCandles(
            'BTCUSDT', btcEntry.pRes.candles, btcEntry.hRes ? btcEntry.hRes.candles : null,
            gamePrices.BTCUSDT || null, riskCfg, btcEntry.pRes.source,
            { tfMode: tf, macro, btcContext: null }
          );
          btcContext = {
            dirScore: btcSpot.dirScore,
            score: btcSpot.score,
            htfTrend: btcSpot.metrics.htfTrend,
            regime: btcSpot.metrics.regime
          };
        }

        fList.forEach(({ sym, pRes, hRes }) => {
          const tfDesc = tf === '4h' ? '近7~14日結構' : tf === '15m' ? '近12~24h結構' : '近2~5日結構';
          if (!usedSource) usedSource = `${pRes.source}（${tf}＋${htf}＋${tfDesc}・多因子）`;
          const spotItem = analyzeSymbolFromCandles(
            sym, pRes.candles, hRes ? hRes.candles : null, gamePrices[sym] || null, riskCfg, pRes.source,
            { tfMode: tf, macro, btcContext: sym === 'BTCUSDT' ? null : btcContext }
          );
          items.push(spotItem);
          const pg = computePlannedOrdersForSymbol(
            sym, pRes.candles, hRes ? hRes.candles : null,
            gamePrices[sym] || null, riskCfg, macro, tf, spotItem.dirScore, entryStyle,
            sym === 'BTCUSDT' ? null : btcContext
          );
          if (pg) plannedOrders.push(pg);
        });
      }

      if (publicFailed || !items.length) {
        items.length = 0;
        plannedOrders.length = 0;
        const domMap = await scanGamePricesFallback(symbols);
        usedSource = '遊戲盤面備援（24h 漲跌）';
        symbols.forEach(sym => {
          const domInfo = domMap[sym] || null;
          const spotItem = analyzeSymbolFromDomFallback(sym, domInfo, riskCfg);
          items.push(spotItem);
          const pg = computePlannedOrdersForSymbol(
            sym, null, null, domInfo?.price || gamePrices[sym] || null, riskCfg, an.macro, tf, spotItem.dirScore, settings.ex.planEntryStyle || 'close', null
          );
          if (pg) plannedOrders.push(pg);
        });
      }

      readExchangeSnapshot();
      const balance = state.ex.balance || 0;
      const alloc = allocateCapitalAcrossCoins(items, balance, riskCfg);
      // 先依主力單評分高低排序，再執行總倉上限內的資金配置，確保 gIdx 對齊！
      plannedOrders.sort((a, b) => {
        const sa = a.orders?.[0]?.planScore ?? -99;
        const sb = b.orders?.[0]?.planScore ?? -99;
        if (sb !== sa) return sb - sa;
        const ra = a.orders?.[0]?.realRr ?? 0;
        const rb = b.orders?.[0]?.realRr ?? 0;
        return rb - ra;
      });
      const planAlloc = allocatePlannedOrderCapital(plannedOrders, balance, riskCfg);

      an.items = items;
      an.plannedOrders = plannedOrders;
      an.sourceLabel = usedSource;
      an.balanceSnapshot = balance;
      an.totalAllocated = alloc.totalAllocated;
      an.reserveCash = alloc.reserveCash;
      an.totalPlanAllocated = planAlloc.totalPlanAllocated;
      an.planReserveCash = planAlloc.planReserveCash;
      an.planRanking = planAlloc.planRanking;
      an.updatedAt = Date.now();
      an.error = '';

      addLog(`方案 A 三幣＋計畫委託完成（${usedSource}）：` +
        items.map(i => `${i.ticker}=${i.actionLabel}(${i.score}分)`).join('、'));
      if (an.macro.fngValue != null) {
        addLog(`市場情緒：恐慌與貪婪指數 ${an.macro.fngValue}（${an.macro.fngLabel}）`);
      }
      setStatus(`分析完成：即時建議與推薦計畫委託皆已更新`);
    } catch (err) {
      an.error = `分析失敗：${err.message}`;
      addLog(an.error);
      setStatus(an.error);
    } finally {
      an.loading = false;
      renderExchangeAnalysis();
      updateFooterUI();
    }

    if (allowAutoAi && settings.ex.autoRunAi && (settings.ex.geminiApiKey || '').trim() && (an.items.length || an.plannedOrders.length)) {
      await runPlanBAiAnalysis();
    }
  }

  function applyAdviceToStrategy(item) {
    if (!item) return;
    settings.ex.leverage = item.leverage;
    settings.ex.marginMode = 'fixed';
    if (item.margin >= 10000) settings.ex.marginFixed = item.margin;
    settings.ex.tpPct = item.tpPct;
    settings.ex.slPct = item.slPct;
    settings.ex.directionMode = item.action === 'long' ? 'long' : item.action === 'short' ? 'short' : 'both';
    saveSettings();
    renderExchangeDash();
    addLog(`已套用 ${item.ticker} 建議參數至總覽下單區：${item.leverage}x、本金 ${formatNumber(settings.ex.marginFixed)}、止盈 +${item.tpPct}%、止損 -${item.slPct}%。`);
    setStatus(`已套用 ${item.ticker} 建議參數到「總覽」下單區`);
  }

  async function executeAdviceOrder(item) {
    if (!item || item.action === 'wait') return;
    if (state.ex.busy) return;

    if (!isOnExchangePage()) {
      const okEnter = await enterExchange();
      if (!okEnter) return;
    }

    const orderMargin = item.margin >= 10000 ? item.margin : calcOrderMargin();
    const afm = calcFeeMeta(orderMargin, item.leverage, item.tpPct, item.slPct);
    const dirTxt = item.action === 'long' ? '買多（看漲）' : '買空（看跌）';
    const modeTxt = settings.ex.dryRun ? '模擬演練' : '實盤執行';
    const ok = window.confirm(
      `【依分析建議一鍵下單確認】\n\n` +
      `• 模式：${modeTxt}\n` +
      `• 幣種與方向：${item.symbol} ${dirTxt}\n` +
      `• 建議本金：${formatNumber(orderMargin)} 楓幣 ｜ 槓桿：${item.leverage}x\n` +
      `• 預估手續費：開倉 ~${formatNumber(afm.openFee)} ／ 來回 ~${formatNumber(afm.roundTripFee)}（${afm.breakEvenRoi}%本金）\n` +
      `• 回本與建議：≥ +${afm.breakEvenRoi}% 打平｜建議 ≥ +${afm.suggestMinTpRoi}% 平倉才算賺\n` +
      `• 原生止盈：+${item.tpPct}%（扣費淨賺約 +${formatNumber(afm.netTpProfit)}）\n` +
      `• 原生止損：-${item.slPct}%（含費最多虧 -${formatNumber(afm.netSlLoss)}）\n\n` +
      `※ 此單採獨立參數下單，不會覆蓋「總覽」的常規策略設定。確定送出嗎？`
    );
    if (!ok) return;

    try {
      await ensureExchangeSymbol(item.symbol, 750);
    } catch (err) {
      setStatus(`切換幣種 ${item.symbol} 失敗：${err.message}`);
      return;
    }

    const success = await openExPosition(item.action, `分析報告建議（推薦 ${item.score}分）`, true, {
      symbol: item.symbol,
      leverage: item.leverage,
      margin: Math.max(10000, orderMargin),
      tpPct: item.tpPct,
      slPct: item.slPct,
      syncNativeTpSl: true,
      tag: '分析建議'
    });
    if (success) {
      renderExchangeViews();
      showPage('ex_dash');
    }
  }

  function formatAiTextHtml(text) {
    return escapeHtml(text || '')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  }

  /* ==========================================================================
   * 9.7 賭狗專區引擎（50x~100x 高倍娛樂單分析＋插針埋伏＋AI 賭狗軍師）
   * ========================================================================== */
  function calcDegenBudget() {
    const dcfg = settings.ex.degen;
    const avail = state.ex.balance || state.ex.degen.balanceSnapshot || 0;
    if (dcfg.budgetMode === 'fixed') {
      const target = Math.max(10000, Math.floor(dcfg.budgetFixed || 5000000));
      return avail >= 10000 ? Math.min(target, avail) : target;
    }
    if (avail < 10000) return 0;
    const raw = avail * (Math.min(100, Math.max(1, dcfg.budgetPct || 10)) / 100);
    return Math.max(10000, roundCleanMargin(raw) || 10000);
  }

  function calcEstLiqPct(leverage) {
    // 逐倉理論爆倉距（扣除維持保證金與雙邊手續費保守估計）
    if (leverage >= 100) return 0.85;
    if (leverage >= 75) return 1.15;
    if (leverage >= 50) return 1.80;
    if (leverage >= 25) return 3.70;
    if (leverage >= 20) return 4.65;
    if (leverage >= 10) return 9.50;
    if (leverage >= 1) return Math.max(0.5, Number(((100 / leverage) * 0.90).toFixed(2)));
    return 19.20;
  }

  function analyzeDegenSymbol(symbol, k5m, k15m, k1h, gamePrice, macro, dcfg, budget, sourceName) {
    const ticker = symbol.replace(/USDT$/i, '');
    const c15 = (k15m && k15m.length >= 25) ? k15m : k1h;
    const hasKlines = Array.isArray(c15) && c15.length >= 20;
    const fundingPct = macro?.fundingMap?.[symbol] ?? null;
    const fngVal = macro?.fngValue ?? null;

    if (!hasKlines) {
      const price = gamePrice || 0;
      if (!price) return null;
      const lev = dcfg.levPref === 'auto' ? 75 : Number(dcfg.levPref);
      const side = 'short';
      const liqDist = calcEstLiqPct(lev);
      const tpRoi = dcfg.tpRoi || 100;
      const slRoi = dcfg.noSl ? 0 : (dcfg.slRoi || 45);
      const fm = calcFeeMeta(budget, lev, tpRoi, slRoi);
      const feePct = fm.breakEvenRoi;
      const tpPrice = roundTriggerPrice(price * (1 - tpRoi / (lev * 100)));
      const slPrice = slRoi > 0 ? roundTriggerPrice(price * (1 + slRoi / (lev * 100))) : 0;
      const liqPrice = roundTriggerPrice(price * (1 + liqDist / 100));
      const wickDist = lev === 100 ? 1.4 : lev === 75 ? 1.9 : 2.6;
      const wickTrig = roundTriggerPrice(price * (1 + wickDist / 100));
      return {
        symbol, ticker, price, side, leverage: lev,
        score: 52, heatLabel: '盲測估算',
        modeTag: '備援模式',
        reasons: ['無法連線公開 5m/15m K 線，僅依盤面現價試算爆倉與翻倍目標'],
        marketSetup: {
          symbol, ticker, side, leverage: lev,
          entryPrice: price, feePct, estOpenFee: fm.openFee, estFee: fm.roundTripFee,
          suggestMinTpRoi: fm.suggestMinTpRoi, suggestNetRoi: fm.suggestNetRoi,
          liqDist, liqPrice, tpRoi, tpPrice, slRoi, slPrice,
          estProfit: fm.grossTpProfit, estNetProfit: fm.netTpProfit, estNetTpRoi: fm.netTpRoi,
          estLoss: slRoi > 0 ? fm.grossSlLoss : budget,
          estNetLoss: slRoi > 0 ? fm.netSlLoss : budget
        },
        wickSetup: {
          id: `degen_wick_${symbol}`,
          symbol, ticker, side,
          title: `插針 ${formatExPrice(wickTrig)} 埋伏買空 ${lev}x`,
          triggerPrice: wickTrig, distPct: wickDist,
          leverage: lev, margin: budget,
          tpPrice: roundTriggerPrice(wickTrig * (1 - tpRoi / (lev * 100))),
          slPrice: slRoi > 0 ? roundTriggerPrice(wickTrig * (1 + slRoi / (lev * 100))) : 0,
          tpRoiPct: tpRoi, slRoiPct: slRoi,
          feePct, estFee: fm.roundTripFee, suggestMinTpRoi: fm.suggestMinTpRoi,
          liqPrice: roundTriggerPrice(wickTrig * (1 + liqDist / 100)),
          estProfit: fm.grossTpProfit, estNetProfit: fm.netTpProfit,
          estLoss: slRoi > 0 ? fm.netSlLoss : budget,
          reasons: [`估算高檔針尖 (+${wickDist}%) 埋伏空單`]
        },
        metrics: { atr15Pct: null, rsi15: null, volSpike: null, roc3: null, fundingPct }
      };
    }

    const closes15 = c15.map(c => c.close);
    const kLast = closes15[closes15.length - 1];
    const price = (gamePrice && gamePrice > 0) ? gamePrice : kLast;
    const scale = (gamePrice && gamePrice > 0 && Math.abs(gamePrice - kLast) / kLast > 0.05) ? (gamePrice / kLast) : 1;

    const ema5_15 = calcEMA(closes15, 5);
    const ema13_15 = calcEMA(closes15, 13);
    const rsi15 = calcRSI(closes15, 14);
    const bb15 = calcBollinger(closes15, 20, 2);
    const atr15Raw = calcATR(c15, 14);
    const atr15Pct = (atr15Raw && kLast > 0) ? (atr15Raw / kLast) * 100 : 0.6;

    // 5m 短線急衝動能
    let roc3 = 0;
    let volSpike = 1;
    let bull5m = null;
    if (Array.isArray(k5m) && k5m.length >= 25) {
      const c5 = k5m.map(c => c.close);
      const e5 = calcEMA(c5, 5);
      const e13 = calcEMA(c5, 13);
      if (e5 && e13) bull5m = e5 > e13;
      const base3 = c5[c5.length - 4] || c5[0];
      roc3 = base3 > 0 ? ((c5[c5.length - 1] - base3) / base3) * 100 : 0;
      const rVol = k5m.slice(-3).reduce((s, c) => s + (c.vol || 0), 0) / 3;
      const pVol = k5m.slice(-23, -3).reduce((s, c) => s + (c.vol || 0), 0) / 20;
      volSpike = pVol > 0 ? rVol / pVol : 1;
    }

    // 計算「賭狗方向分數」與「爆發力分數」
    let dirPts = 0;
    let heatPts = 42;
    const reasons = [];

    if (ema5_15 && ema13_15) {
      const spreadPct = ((ema5_15 - ema13_15) / ema13_15) * 100;
      if (spreadPct > 0.12) dirPts += 14;
      else if (spreadPct < -0.12) dirPts -= 14;
      heatPts += Math.min(18, Math.round(Math.abs(spreadPct) * 28));
    }

    if (bull5m === true) dirPts += 9;
    else if (bull5m === false) dirPts -= 9;

    if (volSpike >= 1.8) {
      heatPts += 18;
      reasons.push(`5m 成交量爆出均量 ${volSpike.toFixed(1)} 倍，短線容易走出大波段`);
      if (roc3 > 0.15) dirPts += 10;
      else if (roc3 < -0.15) dirPts -= 10;
    } else if (volSpike >= 1.25) {
      heatPts += 8;
    }

    if (rsi15 != null) {
      if (rsi15 <= 28) {
        dirPts += 16;
        heatPts += 12;
        reasons.push(`15m RSI 跌到 ${rsi15.toFixed(0)}（超賣），賭反彈軋空賠率佳`);
      } else if (rsi15 >= 72) {
        dirPts -= 16;
        heatPts += 12;
        reasons.push(`15m RSI 衝上 ${rsi15.toFixed(0)}（過熱），賭急殺回落勝率高`);
      } else if (rsi15 >= 56 && dirPts > 0) {
        dirPts += 6;
      } else if (rsi15 <= 44 && dirPts < 0) {
        dirPts -= 6;
      }
    }

    if (bb15) {
      if (bb15.pctB <= 0.08) {
        dirPts += 10;
        reasons.push('貼近 15m 布林下軌，短線出現急彈訊號');
      } else if (bb15.pctB >= 0.92) {
        dirPts -= 10;
        reasons.push('刺穿 15m 布林上軌，留意急回洗盤');
      }
    }

    if (fundingPct != null) {
      if (fundingPct <= -0.02) {
        dirPts += 8;
        heatPts += 6;
        reasons.push(`費率為負 (${fundingPct.toFixed(3)}%)，空頭擁擠易觸發軋空`);
      } else if (fundingPct >= 0.03) {
        dirPts -= 8;
        heatPts += 6;
        reasons.push(`費率偏正 (${fundingPct.toFixed(3)}%)，多頭擁擠易向下插針`);
      }
    }
    if (fngVal != null && fngVal <= 15) {
      reasons.push(`恐慌指數 ${fngVal}（極度恐慌），盤面容易劇烈插針`);
    }

    const side = dirPts >= 0 ? 'long' : 'short';
    const isShort = side === 'short';
    const momentumScore = Math.max(25, Math.min(98, Math.round(heatPts + Math.abs(dirPts) * 0.45)));

    // 決定槓桿：低波動強訊號 → 100x；中等波動/訊號 → 75x；高波動 → 50x
    let leverage = 50;
    if ([50, 75, 100].includes(Number(dcfg.levPref))) {
      leverage = Number(dcfg.levPref);
    } else if (atr15Pct <= 0.45 && Math.abs(dirPts) >= 24) {
      leverage = 100;
    } else if (atr15Pct <= 0.72 && Math.abs(dirPts) >= 16) {
      leverage = 75;
    } else {
      leverage = 50;
    }

    const modeTag = Math.abs(dirPts) >= 26
      ? (side === 'long' && rsi15 != null && rsi15 <= 30 ? '抄底反彈賭局' : side === 'short' && rsi15 != null && rsi15 >= 70 ? '摸頂回殺賭局' : '動能突破衝刺')
      : (momentumScore >= 72 ? '劇烈插針博弈' : '震盪賭方向');
    const heatLabel = momentumScore >= 80 ? '🔥 極度刺激' : momentumScore >= 65 ? '⚡ 波動充沛' : '🎲 一般娛樂';

    if (!reasons.length) {
      reasons.push(`15m 波動 ATR=${atr15Pct.toFixed(2)}%，${isShort ? '短線偏弱順勢賭空' : '短線偏強順勢賭多'}`);
    }

    const liqDist = calcEstLiqPct(leverage);
    const tpRoi = dcfg.tpRoi || 100;
    const slRoi = dcfg.noSl ? 0 : (dcfg.slRoi || 45);
    const fm = calcFeeMeta(budget, leverage, tpRoi, slRoi);
    const feePct = fm.breakEvenRoi;
    const tpPrice = roundTriggerPrice(price * (isShort ? (1 - tpRoi / (leverage * 100)) : (1 + tpRoi / (leverage * 100))));
    const slPrice = slRoi > 0 ? roundTriggerPrice(price * (isShort ? (1 + slRoi / (leverage * 100)) : (1 - slRoi / (leverage * 100)))) : 0;
    const liqPrice = roundTriggerPrice(price * (isShort ? (1 + liqDist / 100) : (1 - liqDist / 100)));

    // 計算插針埋伏掛單（15m/1h 布林外軌＋24h針尖）
    const bars24 = (Array.isArray(k1h) && k1h.length >= 24) ? k1h.slice(-24) : c15.slice(-24);
    const hi24 = Math.max(...bars24.map(c => c.high)) * scale;
    const lo24 = Math.min(...bars24.map(c => c.low)) * scale;
    let wickTrig;
    if (isShort) {
      const target = bb15 ? Math.max(bb15.upper * scale * 1.003, price * 1.012) : price * 1.018;
      wickTrig = hi24 > price * 1.008 && hi24 < price * 1.05 ? Math.max(target, hi24) : Math.min(target, price * 1.038);
    } else {
      const target = bb15 ? Math.min(bb15.lower * scale * 0.997, price * 0.988) : price * 0.982;
      wickTrig = lo24 < price * 0.992 && lo24 > price * 0.95 ? Math.min(target, lo24) : Math.max(target, price * 0.962);
    }
    wickTrig = roundTriggerPrice(wickTrig);
    const wickDistPct = Number((((wickTrig - price) / price) * 100).toFixed(2));
    const wickTpPrice = roundTriggerPrice(wickTrig * (isShort ? (1 - tpRoi / (leverage * 100)) : (1 + tpRoi / (leverage * 100))));
    const wickSlPrice = slRoi > 0 ? roundTriggerPrice(wickTrig * (isShort ? (1 + slRoi / (leverage * 100)) : (1 - slRoi / (leverage * 100)))) : 0;
    const wickLiqPrice = roundTriggerPrice(wickTrig * (isShort ? (1 + liqDist / 100) : (1 - liqDist / 100)));

    return {
      symbol, ticker, price, side, leverage,
      score: momentumScore, heatLabel, modeTag,
      source: sourceName,
      reasons: reasons.slice(0, 3),
      marketSetup: {
        symbol, ticker, side, leverage,
        entryPrice: price, feePct, estOpenFee: fm.openFee, estFee: fm.roundTripFee,
        suggestMinTpRoi: fm.suggestMinTpRoi, suggestNetRoi: fm.suggestNetRoi,
        liqDist, liqPrice, tpRoi, tpPrice, slRoi, slPrice,
        estProfit: fm.grossTpProfit, estNetProfit: fm.netTpProfit, estNetTpRoi: fm.netTpRoi,
        estLoss: slRoi > 0 ? fm.grossSlLoss : budget,
        estNetLoss: slRoi > 0 ? fm.netSlLoss : budget
      },
      wickSetup: {
        id: `degen_wick_${symbol}`,
        symbol, ticker, side,
        title: `${isShort ? '漲到針尖' : '跌到針尖'} ${formatExPrice(wickTrig)} 埋伏${isShort ? '空' : '多'} ${leverage}x`,
        triggerPrice: wickTrig, distPct: wickDistPct,
        leverage, margin: budget,
        tpPrice: wickTpPrice, slPrice: wickSlPrice,
        tpRoiPct: tpRoi, slRoiPct: slRoi,
        feePct, estFee: fm.roundTripFee, suggestMinTpRoi: fm.suggestMinTpRoi,
        liqPrice: wickLiqPrice,
        estProfit: fm.grossTpProfit, estNetProfit: fm.netTpProfit,
        estLoss: slRoi > 0 ? fm.netSlLoss : budget,
        reasons: [`賭 ${isShort ? '衝高插針回落' : '急殺插針反彈'}（距現價 ${wickDistPct >= 0 ? '+' : ''}${wickDistPct}%）`]
      },
      metrics: { atr15Pct, rsi15, volSpike, roc3, fundingPct }
    };
  }

  async function runDegenAnalysis() {
    const dg = state.ex.degen;
    if (dg.loading) return;
    dg.loading = true;
    dg.error = '';
    renderExchangeDegen();
    updateFooterUI();
    setStatus('賭狗專區：正在掃描 5m/15m 爆量與插針位置…');

    try {
      readExchangeSnapshot();
      const symbols = state.ex.availableSymbols.length
        ? state.ex.availableSymbols.map(s => s.code)
        : EX_DEFAULT_SYMBOLS.slice();
      const balance = state.ex.balance || 0;
      dg.balanceSnapshot = balance;
      const budget = calcDegenBudget();
      dg.budget = budget;
      const dcfg = settings.ex.degen;
      const gamePrices = {};
      if (state.ex.symbol && state.ex.price) gamePrices[state.ex.symbol] = state.ex.price;

      const macroPromise = Promise.all([
        fetchFearAndGreed(),
        Promise.all(symbols.map(async sym => ({ sym, rate: await fetchFundingRate(sym) })))
      ]).then(([fng, rateArr]) => {
        const fundingMap = {};
        rateArr.forEach(x => { if (x.rate != null) fundingMap[x.sym] = x.rate; });
        return { fngValue: fng ? fng.value : null, fngLabel: fng ? fng.label : '', fundingMap };
      }).catch(() => ({ fngValue: null, fngLabel: '', fundingMap: {} }));

      const items = [];
      let usedSource = '';
      let failed = false;

      try {
        const [rawList, macro] = await Promise.all([
          Promise.all(symbols.map(async sym => {
            const [r5, r15, r1h] = await Promise.all([
              fetchPublicKlines(sym, '5m', 40).catch(() => null),
              fetchPublicKlines(sym, '15m', 45),
              fetchPublicKlines(sym, '1h', 30).catch(() => null)
            ]);
            return { sym, r5, r15, r1h };
          })),
          macroPromise
        ]);
        rawList.forEach(({ sym, r5, r15, r1h }) => {
          if (!usedSource) usedSource = `${r15.source}（5m＋15m＋1h）`;
          const res = analyzeDegenSymbol(
            sym, r5 ? r5.candles : null, r15.candles, r1h ? r1h.candles : null,
            gamePrices[sym] || null, macro, dcfg, budget, r15.source
          );
          if (res) items.push(res);
        });
      } catch (err) {
        failed = true;
        const macro = await macroPromise;
        addLog(`賭狗專區 K 線拉取失敗（${err.message}），切換盤面備援…`);
        const domMap = await scanGamePricesFallback(symbols);
        usedSource = '遊戲盤面備援';
        symbols.forEach(sym => {
          const res = analyzeDegenSymbol(sym, null, null, null, domMap[sym]?.price || gamePrices[sym] || 0, macro, dcfg, budget, usedSource);
          if (res) items.push(res);
        });
      }

      items.sort((a, b) => b.score - a.score);
      dg.items = items;
      dg.sourceLabel = usedSource;
      dg.updatedAt = Date.now();
      addLog(`賭狗專區分析完成（${usedSource}）：頭號標的 ${items[0]?.ticker || '?'} ${items[0]?.side === 'long' ? '多' : '空'} ${items[0]?.leverage}x（熱度 ${items[0]?.score}）`);
      setStatus(`賭狗分析完成：頭號標的 ${items[0]?.ticker || ''}`);
    } catch (err) {
      dg.error = `賭狗分析失敗：${err.message}`;
      addLog(dg.error);
      setStatus(dg.error);
    } finally {
      dg.loading = false;
      renderExchangeDegen();
      updateFooterUI();
    }
  }

  function buildDegenSummaryText() {
    const dg = state.ex.degen;
    if (!dg.items.length) return '';
    const dcfg = settings.ex.degen;
    const lines = [
      `【賭狗專區 50x~100x 娛樂單分析】娛樂本金：${formatNumber(dg.budget)} 楓幣｜風控：${dcfg.noSl ? '不設止損（爆倉歸零）' : `止損 -${dcfg.slRoi}%`}｜止盈 +${dcfg.tpRoi}%`
    ];
    dg.items.forEach((it, i) => {
      const ms = it.marketSetup;
      const ws = it.wickSetup;
      lines.push(`${i === 0 ? '🔥頭號標的 ' : ''}■ ${it.ticker}（現價 ${formatExPrice(it.price)}）→ ${it.side === 'long' ? '買多' : '買空'} ${it.leverage}x｜熱度 ${it.score}/98（${it.modeTag}）`);
      lines.push(`  市價賭一把：來回費 ~${formatNumber(ms.estFee)}（回本+${ms.feePct}%／建議≥+${ms.suggestMinTpRoi}%）｜爆倉 ${formatExPrice(ms.liqPrice)} (±${ms.liqDist}%)｜止盈 ${formatExPrice(ms.tpPrice)}(+${ms.tpRoi}%/淨+${formatNumber(ms.estNetProfit)})`);
      lines.push(`  插針埋伏單：${ws.title}｜TP ${formatExPrice(ws.tpPrice)}(淨+${formatNumber(ws.estNetProfit)})｜回本+${ws.feePct}%｜爆倉約 ${formatExPrice(ws.liqPrice)}`);
      lines.push(`  依據：${it.reasons.join('；')}`);
    });
    return lines.join('\n');
  }

  async function runDegenAiPick() {
    const dg = state.ex.degen;
    const key = (settings.ex.geminiApiKey || '').trim();
    if (!key) {
      dg.aiError = '尚未填入 Gemini API Key，請先到「分析」分頁下方設定金鑰。';
      renderExchangeDegen();
      return;
    }
    if (!dg.items.length) {
      await runDegenAnalysis();
      if (!dg.items.length) return;
    }
    dg.aiLoading = true;
    dg.aiError = '';
    renderExchangeDegen();
    const model = EX_LEGACY_MODEL_MAP[settings.ex.geminiModel] || settings.ex.geminiModel || 'gemini-4-hydrogen';
    const prompt = [
      '你是幽默又直白的「賭狗軍師」，幫玩家評估遊戲幣（楓幣）的 50x~100x 娛樂單。務必簡短有力（200字內、繁體中文），直接說：',
      '1. 【這把最推哪隻】：只選 1 個幣（BTC/ETH/SOL）、市價還是等插針掛單、50x／75x／100x。',
      '2. 【什麼時候該跑】：提醒目標止盈與絕不加倉凹單的底線。',
      '',
      buildDegenSummaryText()
    ].join('\n');
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: 'POST', mode: 'cors', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.6, maxOutputTokens: 600 } })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      const text = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
      dg.aiComment = text || '（模型回傳空白）';
      dg.aiUpdatedAt = Date.now();
    } catch (err) {
      dg.aiError = `AI 點評失敗：${err.message}`;
    } finally {
      dg.aiLoading = false;
      renderExchangeDegen();
    }
  }

  async function executeDegenMarketOrder(item) {
    if (!item || state.ex.busy) return;
    if (!isOnExchangePage()) {
      const okEnter = await enterExchange();
      if (!okEnter) return;
    }
    const ms = item.marketSetup;
    const budget = calcDegenBudget();
    if (budget < 10000) {
      window.alert('目前可用餘額不足 10,000 楓幣，無法開賭狗單。');
      return;
    }
    const dfm = calcFeeMeta(budget, ms.leverage, ms.tpRoi, ms.slRoi);
    const estMaxLoss = ms.slRoi > 0 ? dfm.netSlLoss : budget;
    const dirTxt = ms.side === 'long' ? '買多（賭漲）' : '買空（賭跌）';
    const modeTxt = settings.ex.dryRun ? '模擬演練（不扣幣）' : '實盤娛樂單（會扣楓幣）';
    const customLevNote = ms.leverage === 75 ? '\n※ 遊戲無預設 75x 晶片，將自動點「✎」嘗試輸入 75（若彈提示框請手動填 75）。' : '';
    const ok = window.confirm(
      `【🎰 賭狗專區 ${ms.leverage}x 確認】\n\n` +
      `• 模式：${modeTxt}\n` +
      `• 標的：${item.symbol} ${dirTxt} ${ms.leverage}x\n` +
      `• 娛樂本金：${formatNumber(budget)} 楓幣\n` +
      `• 預估手續費：開倉 ~${formatNumber(dfm.openFee)} ／ 來回 ~${formatNumber(dfm.roundTripFee)}（佔本金 ${dfm.breakEvenRoi}%！）\n` +
      `• 回本與建議：帳面 ≥ +${dfm.breakEvenRoi}% 才打平｜建議 ≥ +${dfm.suggestMinTpRoi}% 平倉才算賺\n` +
      `• 預估爆倉價：${formatExPrice(ms.liqPrice)}（反向約 ${ms.liqDist}%）\n` +
      `• 目標止盈：+${ms.tpRoi}%（約 ${formatExPrice(ms.tpPrice)}，扣費淨賺約 +${formatNumber(dfm.netTpProfit)}）\n` +
      `• 止損設定：${ms.slRoi > 0 ? `-${ms.slRoi}%（約 ${formatExPrice(ms.slPrice)}，含費最多虧 -${formatNumber(estMaxLoss)}）` : '不設止損（扛到爆倉＝本金全歸零）'}${customLevNote}\n\n` +
      `※ 此單不會覆蓋「總覽」的常規策略設定。確定要賭一把嗎？`
    );
    if (!ok) return;

    try {
      await ensureExchangeSymbol(item.symbol, 750);
    } catch (err) {
      setStatus(`切換幣種 ${item.symbol} 失敗：${err.message}`);
      return;
    }

    const okOpen = await openExPosition(ms.side, `賭狗娛樂單 ${ms.leverage}x（${item.modeTag}）`, true, {
      symbol: item.symbol,
      leverage: ms.leverage,
      margin: budget,
      tpPct: ms.tpRoi,
      slPct: ms.slRoi,
      syncNativeTpSl: true,
      tag: '賭狗'
    });
    if (okOpen) {
      renderExchangeViews();
      showPage('ex_dash');
    }
  }


  function exHistoryToCsv(source = 'helper') {
    if (source === 'game') {
      const rows = [['時間', '幣種', '方向', '槓桿', '類型', '開倉價', '平倉價', '淨損益', '手續費', '資金費', '還原毛損益']];
      (state.ex.gameHistory || []).forEach(x => {
        rows.push([
          x.closedAtText || new Date(x.closedAt).toLocaleString('zh-TW', { hour12: false }),
          x.symbol, x.side === 'long' ? '多' : '空', `${x.leverage}x`, x.actionText || '平倉',
          x.entryPrice, x.exitPrice, x.pnl, x.fee, x.fundingFee, x.grossPnl
        ]);
      });
      return rows.map(r => r.map(c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(',')).join('\n');
    }
    const rows = [['平倉時間', '模式', '標籤', '幣種', '方向', '槓桿', '本金', '開倉價', '平倉價', '毛損益', '手續費', '淨損益', '淨ROI(%)', '原因']];
    (state.ex.history || []).forEach(x => {
      rows.push([
        new Date(x.closedAt).toLocaleString('zh-TW', { hour12: false }),
        x.simulated ? '模擬' : '實盤',
        x.tag || '常規',
        x.symbol, x.side === 'long' ? '多' : '空', `${x.leverage}x`, x.margin,
        x.entryPrice, x.exitPrice, x.grossPnl ?? '', x.fee ?? '', x.pnl, x.roiPct, x.reason || ''
      ]);
    });
    return rows.map(r => r.map(c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  function copyExCsv(source) {
    const srcList = source === 'game' ? state.ex.gameHistory : state.ex.history;
    if (!srcList?.length) { addLog('目前沒有交易所紀錄可複製。'); return; }
    const csv = exHistoryToCsv(source);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(csv).then(() => {
        setStatus('交易紀錄 CSV 已複製');
        addLog('已複製交易所交易紀錄 CSV。');
      }, () => addLog('剪貼簿複製失敗，請改用下載 CSV。'));
    } else {
      addLog('瀏覽器不支援剪貼簿，請改用下載 CSV。');
    }
  }

  function downloadExCsv(source) {
    const srcList = source === 'game' ? state.ex.gameHistory : state.ex.history;
    if (!srcList?.length) { addLog('目前沒有交易所紀錄可下載。'); return; }
    const blob = new Blob(['\ufeff' + exHistoryToCsv(source)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `szg08-exchange-${source}-v${VERSION}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatus('交易紀錄 CSV 已下載');
    addLog(`已下載交易所 ${source === 'game' ? '實盤歷史' : '小幫手紀錄'} CSV。`);
  }

  function diagnoseExchangeDom() {
    readExchangeSnapshot();
    const bgNavNames = new Set([
      'Line社群', '休閒娛樂', '♪ 關', '♪ 開', '☀', '主控台', '人物、外觀', '職業技能',
      '背包', '商店、轉蛋', '倉庫、公倉', '地圖', '購物商場', '任務、副本', '隊伍', '自由市場', '換角色'
    ]);
    const btns = Array.from(document.querySelectorAll('button, [role="button"], [role="tab"]'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => {
        const t = norm(el.textContent || el.getAttribute('aria-label') || '');
        const r = el.getBoundingClientRect();
        if (!t || (r.top <= 200 && bgNavNames.has(t))) return null;
        const idPart = el.id ? `#${el.id}` : '';
        return `${t}${idPart}(y:${Math.round(r.top)})`;
      }).filter(Boolean);

    const exIdEls = Array.from(document.querySelectorAll('[id^="ex"]'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => {
        const tag = el.tagName.toLowerCase();
        const extra = tag === 'input'
          ? `ph=${el.getAttribute('placeholder') || '-'} val=${el.value || '-'}`
          : norm(el.textContent || '').slice(0, 24);
        return `${tag}#${el.id}(${extra})`;
      });

    const inps = Array.from(document.querySelectorAll('input'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => {
        const lbl = norm(el.closest('label, div')?.textContent || '').slice(0, 18);
        return `type=${el.type} id=${el.id || '-'} ph=${el.getAttribute('placeholder') || '-'} val=${el.value || '-'} lbl=${lbl}`;
      });

    addLog(`=== 交易所元件探測 v${VERSION} ===`);
    const drwNow = findOrdersDrawer();
    addLog(`頁面狀態：onExchange=${state.ex.inExchange} depositModal=${state.ex.hasDepositModal} ordersDrawer=${!!drwNow}`);
    addLog(`行情讀取：幣種=${state.ex.symbol || '無'} 現價=${state.ex.price ?? '無'} 漲跌=${state.ex.changeText || '無'} 餘額=${state.ex.balance ?? '無'} 訂單徽章=${state.ex.orderBadge}`);
    addLog(`交易所按鈕(${btns.length})：[${btns.join('、')}]`);
    addLog(`ex* ID 元件(${exIdEls.length})：[${exIdEls.slice(0, 40).join('；') || '無'}]`);
    addLog(`可見輸入框(${inps.length})：[${inps.join('；') || '無'}]`);
    if (state.ex.netSamples.length) {
      addLog(`攔截到交易所相關請求：\n  ${state.ex.netSamples.join('\n  ')}`);
    } else {
      addLog('尚無攔截到交易所 API 紀錄（可先點一下「訂單」或切換 K 線週期再探測）。');
    }
    toggleDrawer('logs');
  }


  /* ==========================================================================
   * 9.75 隊伍／地圖／Boss 唯讀探測工具（供「巡邏並打 Boss」功能開發前收集結構）
   * ========================================================================== */
  function maskInviteCodesInText(txt) {
    return String(txt || '').replace(/\b(?=[A-Za-z0-9]{12}\b)(?=.*[A-Za-z0-9])[A-Za-z0-9]{12}\b/g, m => {
      const hasUpper = /[A-Z]/.test(m);
      const hasLower = /[a-z]/.test(m);
      const hasDigit = /\d/.test(m);
      const fmt = `${hasUpper ? '大' : ''}${hasLower ? '小' : ''}${hasDigit ? '數' : ''}` || '未知';
      return `[12碼已遮蔽:${fmt}]`;
    });
  }

  function summarizeMaskedKeyMap(obj, keyRe) {
    const out = [];
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach(k => {
      if (!keyRe.test(k)) return;
      const v = obj[k];
      if (v == null) { out.push(`${k}=null`); return; }
      if (Array.isArray(v)) {
        const sample = v.length ? safeMaskJson(v[0], 300) : '';
        out.push(`${k}=array[${v.length}]${sample ? ` sample0=${sample}` : ''}`);
      } else if (typeof v === 'object') {
        const subKeys = Object.keys(v);
        const sample = safeMaskJson(v, 360);
        out.push(`${k}={${subKeys.slice(0, 12).join(',')}${subKeys.length > 12 ? `,+${subKeys.length - 12}` : ''}} sample=${sample}`);
      } else {
        out.push(`${k}=${safeMaskJson(maskSensitiveValue(k, v), 100)}`);
      }
    });
    return out;
  }

  function diagnoseMapPartyDom() {
    const topNavNames = new Set([
      'Line社群', '休閒娛樂', '♪ 關', '♪ 開', '☀', '主控台', '人物、外觀', '職業技能',
      '背包', '商店、轉蛋', '倉庫、公倉', '地圖', '購物商場', '任務、副本', '隊伍', '自由市場', '換角色'
    ]);
    const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,[role="heading"]'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => maskInviteCodesInText(norm(el.textContent)))
      .filter(Boolean)
      .slice(0, 20);

    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], dialog'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => {
        const txt = maskInviteCodesInText(spacedText(el)).slice(0, 220);
        return `{id=${el.id || '-'} txt=${txt}}`;
      });

    const tabs = Array.from(document.querySelectorAll('[role="tab"]'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => `${norm(el.textContent)}(sel=${el.getAttribute('aria-selected') || '-'})`)
      .filter(Boolean)
      .slice(0, 24);

    const btns = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => {
        const t = maskInviteCodesInText(norm(el.textContent || el.getAttribute('aria-label') || ''));
        if (!t) return null;
        if (topNavNames.has(t)) return null;
        const r = el.getBoundingClientRect();
        const flags = [];
        if (el.id) flags.push(`#${el.id}`);
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') flags.push('dis');
        const ap = el.getAttribute('aria-pressed');
        const as = el.getAttribute('aria-selected');
        if (ap === 'true' || as === 'true') flags.push('ON');
        const dataAttrs = Array.from(el.attributes || [])
          .filter(a => a.name.startsWith('data-') && a.value.length <= 24)
          .map(a => `${a.name}=${maskSensitiveValue(a.name, a.value)}`);
        if (dataAttrs.length) flags.push(dataAttrs.slice(0, 3).join(','));
        return `${t.slice(0, 28)}${flags.length ? `[${flags.join('|')}]` : ''}(y:${Math.round(r.top)})`;
      })
      .filter(Boolean);

    const inputs = Array.from(document.querySelectorAll('input, textarea, select'))
      .filter(el => !inPanel(el) && isVisible(el))
      .map(el => {
        const tag = el.tagName.toLowerCase();
        const ph = el.getAttribute('placeholder') || '';
        const al = el.getAttribute('aria-label') || '';
        const ml = el.getAttribute('maxlength') || '';
        const rawVal = typeof el.value === 'string' ? el.value : '';
        const lblBox = el.closest('label') || el.parentElement;
        const lbl = lblBox ? maskInviteCodesInText(norm(lblBox.textContent || '')).slice(0, 24) : '';
        if (tag === 'select') {
          const opts = Array.from(el.options || []).slice(0, 8).map(o => norm(o.textContent)).join('/');
          return `select#${el.id || '-'} opts=[${opts}] lbl="${lbl}"`;
        }
        const valInfo = rawVal
          ? `valLen=${rawVal.length}${/^[A-Za-z0-9]{12}$/.test(rawVal.trim()) ? '(12碼英數)' : ''}`
          : 'empty';
        return `${tag}(${el.type || 'text'})#${el.id || '-'} ph="${ph}" al="${al}"${ml ? ` max=${ml}` : ''} ${valInfo} lbl="${lbl}"`;
      });

    // 擷取含 隊伍/邀請碼/地圖/Boss/首領/重生/巡邏/前往/戰鬥 關鍵字的可見短區塊（自動遮蔽 12 碼）
    const kwRe = /隊伍|組隊|退出|離開|邀請碼|代碼|加入|隊長|隊員|地圖|區域|前往|移動|巡邏|探索|自動|Boss|BOSS|首領|頭目|重生|倒數|剩餘|挑戰|進入|攻擊|戰鬥|結束|復活|死亡|補藥|HP|MP/;
    const snippets = [];
    const seenSnip = new Set();
    Array.from(document.querySelectorAll('p, li, span, div, label, td, summary'))
      .filter(el => !inPanel(el) && isVisible(el))
      .forEach(el => {
        if (snippets.length >= 25) return;
        if (el.children && el.children.length > 5) return;
        const txt = maskInviteCodesInText(spacedText(el));
        if (!txt || txt.length < 2 || txt.length > 120) return;
        if (!kwRe.test(txt)) return;
        if (topNavNames.has(txt)) return;
        if (seenSnip.has(txt)) return;
        seenSnip.add(txt);
        snippets.push(txt);
      });

    addLog(`=== 隊伍／地圖／Boss 畫面探測 v${VERSION} ===`);
    addLog(`標題：[${headings.join('、') || '無'}]`);
    if (tabs.length) addLog(`分頁籤(${tabs.length})：[${tabs.join('、')}]`);
    if (dialogs.length) addLog(`彈窗(${dialogs.length})：${dialogs.join(' | ')}`);
    addLog(`按鈕(${btns.length}，前60)：[${btns.slice(0, 60).join('、') || '無'}]`);
    addLog(`輸入／選單(${inputs.length})：[${inputs.join('；') || '無'}]`);
    if (snippets.length) {
      addLog(`關鍵文字片段(${snippets.length})：\n  • ${snippets.join('\n  • ')}`);
    } else {
      addLog('未找到含隊伍／地圖／Boss 關鍵字的可見文字片段。');
    }

    const apiLog = state.probe?.apiLog || [];
    if (apiLog.length) {
      addLog(`已側錄相關 API（共 ${apiLog.length} 筆，已自動遮蔽敏感值與邀請碼）：`);
      apiLog.forEach(r => {
        addLog(`  ★ ${r.method} ${r.pathname}${r.reqType ? ` type=${r.reqType}` : ''} ×${r.count}`);
        if (r.reqMasked) addLog(`    Req: ${r.reqMasked}`);
        if (r.interestKeys?.length) addLog(`    關鍵欄位: ${r.interestKeys.join(', ')}`);
        addLog(`    Res結構: ${r.shape}`);
      });
    } else {
      addLog('目前尚無側錄到的隊伍／地圖／Boss API（請先在遊戲裡實際點開「隊伍」「地圖」「進入／打怪」一次，再回來按「探測隊伍／地圖」）。');
    }
    if (state.drawer !== 'logs') toggleDrawer('logs');
  }

  async function probeBossRespawnsApi() {
    if (state.probe.probing) return;
    state.probe.probing = true;
    addLog(`=== 試查唯讀 API：includeBossRespawns / includeSocial v${VERSION} ===`);
    try {
      const resolvedId = await resolveAccountCharacterId().catch(() => null);
      const charId = resolvedId || state.characterId;
      if (resolvedId && String(resolvedId) !== String(state.characterId || '')) {
        state.characterId = resolvedId;
        state.characterName = null;
      } else if (charId) {
        state.characterId = charId;
      }
      const basePayload = {
        type: 'sync', fullSync: 1, acceptViewDelta: 1,
        viewAlbum: 1, viewTrade: 1, viewGacha: 1, viewLeanEnemies: 1,
        includeSocial: false, includeBossRespawns: true, includeLeisure: false
      };
      if (charId) basePayload.characterId = Number(charId) || charId;

      const data1 = await postGame(basePayload);
      const topKeys = Object.keys(data1 || {});
      addLog(`[1/2 includeBossRespawns=true] 回應頂層欄位(${topKeys.length})：[${topKeys.join(', ')}]`);

      const keyRe = /boss|respawn|party|team|map|area|zone|field|loc|world|dungeon|combat|battle|patrol|hunt|invite|social|enemy|enemies|monster/i;
      const topHits = summarizeMaskedKeyMap(data1, keyRe);
      if (topHits.length) {
        addLog(`頂層相關資料：\n  • ${topHits.join('\n  • ')}`);
      } else {
        addLog('頂層未發現含 boss / respawn / map / party 關鍵字的欄位。');
      }

      if (data1?.character && typeof data1.character === 'object') {
        const charHits = summarizeMaskedKeyMap(data1.character, keyRe);
        addLog(`character 欄位相關資料(${charHits.length})：\n  • ${charHits.slice(0, 20).join('\n  • ') || '無'}`);
      }

      await sleep(900);
      const socialPayload = { ...basePayload, includeSocial: true, includeBossRespawns: true };
      try {
        const data2 = await postGame(socialPayload);
        const sTopKeys = Object.keys(data2 || {});
        const extraKeys = sTopKeys.filter(k => !topKeys.includes(k));
        addLog(`[2/2 includeSocial=true] 新增頂層欄位：[${extraKeys.join(', ') || '無'}]`);
        const socHits = summarizeMaskedKeyMap(data2, /social|party|team|invite|guild|friend|boss|respawn/i);
        if (socHits.length) {
          addLog(`social / party 相關資料：\n  • ${socHits.slice(0, 16).join('\n  • ')}`);
        }
      } catch (err2) {
        addLog(`[2/2 includeSocial=true] 失敗（不影響）：${err2?.message || err2}`);
      }

      // 補充：隊伍冷卻／Boss 詳情檢查（供診斷為何顯示可挑戰或提早退圖）
      const sTime = Number(data1?.serverTime) || Date.now();
      const respawns = Array.isArray(data1?.bossRespawns) ? data1.bossRespawns : [];
      const bTimers = data1?.bossTimers && typeof data1.bossTimers === 'object' ? data1.bossTimers : {};
      const myCds = data1?.character?.bossCooldowns && typeof data1.character.bossCooldowns === 'object' ? data1.character.bossCooldowns : {};
      const futureTimers = Object.keys(bTimers)
        .filter(k => Number(bTimers[k]) > sTime)
        .map(k => `${k}:${Math.ceil((Number(bTimers[k]) - sTime) / 60000)}m${Number(myCds[k]) > sTime ? '(含個人)' : '(疑隊伍)'}`);
      const pCodeRaw = data1?.party?.code ? String(data1.party.code).trim().toUpperCase() : '';
      const aCodeRaw = data1?.accountParty?.code ? String(data1.accountParty.code).trim().toUpperCase() : '';
      addLog(`[組隊欄位核對] party=${pCodeRaw ? `有(${maskPartyCode(pCodeRaw)})` : '無(未組隊)'}｜accountParty=${aCodeRaw ? `有(${maskPartyCode(aCodeRaw)})` : '無'}｜是否相同=${pCodeRaw && aCodeRaw ? (pCodeRaw === aCodeRaw ? '是' : '否') : '—'}`);
      const notAvail = respawns.filter(r => r && r.available !== true).map(r => `${r.name}(av=${r.available},sp=${r.spawned})`);
      const spawnedNow = respawns.filter(r => r && r.spawned === true).map(r => `${r.name}(av=${r.available})`);
      const futureDeadlines = respawns
        .filter(r => r && Number(r.deadline || 0) > sTime)
        .slice(0, 24)
        .map(r => `${r.name}:${Math.ceil((Number(r.deadline) - sTime) / 60000)}m(sp=${r.spawned},av=${r.available})`);
      addLog(`[Boss狀態] serverTime=${new Date(sTime).toLocaleTimeString('zh-TW', { hour12: false })}｜清單=${respawns.length}｜available!=true:${notAvail.length ? notAvail.join('、') : '無'}｜spawned=true:${spawnedNow.length ? spawnedNow.join('、') : '無'}`);
      addLog(`[bossRespawns未來deadline] ${futureDeadlines.length ? futureDeadlines.join('、') : '無'}`);
      addLog(`[bossTimers未來] ${futureTimers.length ? futureTimers.join('、') : '無'}`);
      if (Array.isArray(data1?.party?.members) && data1.party.members.length) {
        const m0 = data1.party.members[0];
        const mKeys = m0 && typeof m0 === 'object' ? Object.keys(m0) : [];
        const hasCdField = data1.party.members.some(m => m && Object.keys(m).some(k => /boss|cool|timer|cd/i.test(k)));
        addLog(`[party.members] 人數=${data1.party.members.length}｜成員欄位=[${mKeys.join(', ')}]｜含冷卻欄位=${hasCdField ? '是' : '否'}`);
        if (hasCdField) {
          addLog(`  sample0=${safeMaskJson(m0, 320)}`);
        }
      }
      const nonNullEnemies = Array.isArray(data1?.enemies) ? data1.enemies.filter(Boolean) : [];
      addLog(`[enemies] 陣列長度=${Array.isArray(data1?.enemies) ? data1.enemies.length : 0}｜非空筆數=${nonNullEnemies.length}${nonNullEnemies.length ? `｜sample0=${safeMaskJson(nonNullEnemies[0], 260)}` : ''}`);

      addLog('試查完成（全程唯讀 sync，未變更任何遊戲狀態）。請點「複製」貼回即可。');
    } catch (err) {
      addLog(`試查失敗：${err?.message || err}`);
    } finally {
      state.probe.probing = false;
      if (state.drawer !== 'logs') toggleDrawer('logs');
    }
  }

  /* ==========================================================================
   * 9.78 巡邏打王引擎（讀 sync JSON → 暫存12碼退隊 → 逐隻前往擊殺 → 回原隊／同圖／掛機）
   * ========================================================================== */
  function loadBossStorage() {
    // 清除舊版 v1 暫存碼（舊版曾誤將 accountParty.code 當成本角色隊伍碼寫入）
    try { localStorage.removeItem(BOSS_META_LEGACY_KEY); } catch (_) { /* ignore */ }
    try {
      const m = JSON.parse(localStorage.getItem(BOSS_META_KEY) || 'null');
      if (m && typeof m === 'object' && typeof m.code === 'string' && /^[A-Za-z0-9]{12}$/.test(m.code.trim())) {
        const srcTag = m.source === 'manual' ? 'manual' : (m.source === 'leave' ? 'leave' : '');
        if (srcTag) {
          state.boss.savedParty = {
            code: m.code.trim().toUpperCase(),
            source: srcTag,
            characterId: m.characterId != null ? String(m.characterId) : '',
            characterName: String(m.characterName || ''),
            originMap: String(m.originMap || ''),
            originMapName: String(m.originMapName || ''),
            originTeammateName: String(m.originTeammateName || ''),
            leader: !!m.leader,
            savedAt: Number(m.savedAt) || Date.now(),
            pendingRejoin: !!m.pendingRejoin
          };
        } else {
          localStorage.removeItem(BOSS_META_KEY);
        }
      }
    } catch (_) { /* ignore */ }
    try {
      const h = JSON.parse(localStorage.getItem(BOSS_HISTORY_KEY) || '[]');
      if (Array.isArray(h)) state.boss.history = h.slice(0, 100);
    } catch (_) { /* ignore */ }
  }

  function getActiveSavedPartyForChar() {
    const sp = state.boss.savedParty;
    if (!sp || !sp.code || !/^[A-Za-z0-9]{12}$/.test(sp.code)) return null;
    if (sp.characterId && state.characterId && String(sp.characterId) !== String(state.characterId)) {
      return null;
    }
    if (!sp.pendingRejoin && sp.source !== 'manual') return null;
    return sp;
  }

  function saveBossMeta() {
    try {
      if (state.boss.savedParty && state.boss.savedParty.code) {
        localStorage.setItem(BOSS_META_KEY, JSON.stringify(state.boss.savedParty));
      } else {
        localStorage.removeItem(BOSS_META_KEY);
      }
    } catch (_) { /* ignore */ }
  }

  function saveBossHistory() {
    try {
      localStorage.setItem(BOSS_HISTORY_KEY, JSON.stringify(state.boss.history.slice(0, 100)));
    } catch (_) { /* ignore */ }
  }

  function pushBossHistory(entry) {
    state.boss.history.unshift({
      id: Date.now() + Math.floor(Math.random() * 1000),
      at: Date.now(),
      ...entry
    });
    if (state.boss.history.length > 100) state.boss.history.length = 100;
    saveBossHistory();
  }

  function bossClickSafe(el) {
    if (!el) throw new Error('找不到目標按鈕');
    const name = buttonName(el);
    if (BOSS_FORBIDDEN_RE.test(name)) {
      throw new Error(`安全攔截：拒絕自動點擊「${name}」`);
    }
    const isHudOrSkill = !!(
      el.hasAttribute?.('data-fourth-cast') ||
      el.hasAttribute?.('data-hud-preset') ||
      el.closest?.('nav, [role="navigation"], header')
    );
    if (!isHudOrSkill) {
      try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_) { /* ignore */ }
    }
    el.click();
  }

  function findTopNavBtn(pageName) {
    const candidates = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"]'))
      .filter(el => !inPanel(el) && isVisible(el));
    const exact = candidates.filter(el => norm(el.textContent || el.getAttribute('aria-label') || '') === pageName);
    if (exact.length) {
      exact.sort((a, b) => {
        const aScore = (a.closest('nav, [role="navigation"], header') ? -1000 : 0) + a.getBoundingClientRect().top;
        const bScore = (b.closest('nav, [role="navigation"], header') ? -1000 : 0) + b.getBoundingClientRect().top;
        return aScore - bScore;
      });
      return exact[0];
    }
    return findNavButton(pageName);
  }

  function bossWait(fn, timeoutMs = 8000, pollMs = 250) {
    return new Promise(resolve => {
      const t0 = Date.now();
      (function check() {
        if (state.boss.stop) return resolve(null);
        try {
          const val = fn();
          if (val) return resolve(val);
        } catch (_) { /* ignore */ }
        if (Date.now() - t0 >= timeoutMs) return resolve(null);
        setTimeout(check, pollMs);
      })();
    });
  }

  async function bossSleep(ms) {
    const step = 200;
    let left = Math.max(0, ms);
    while (left > 0) {
      if (state.boss.stop) return false;
      const chunk = Math.min(step, left);
      await sleep(chunk);
      left -= chunk;
    }
    return true;
  }

  function textMatchesBossName(txt, bossName) {
    const s = norm(txt);
    const n = norm(bossName);
    if (!s || !n) return false;
    let idx = s.indexOf(n);
    while (idx !== -1) {
      const prev = idx > 0 ? s[idx - 1] : '';
      const next = idx + n.length < s.length ? s[idx + n.length] : '';
      // 前後不可緊貼其他中文字或英數字，避免「蘑菇王」誤配「殭屍蘑菇王」或「蘑菇王棲息地」
      const prevWord = /[\u4e00-\u9fffA-Za-z0-9]/.test(prev);
      const nextWord = /[\u4e00-\u9fffA-Za-z0-9]/.test(next);
      if (!prevWord && !nextWord) return true;
      idx = s.indexOf(n, idx + 1);
    }
    return false;
  }

  function formatRemainDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '可挑戰';
    const totalSec = Math.ceil(ms / 1000);
    if (totalSec < 60) return `冷卻 ${totalSec}秒`;
    const min = Math.floor(totalSec / 60);
    if (min < 60) return `冷卻 ${min}分`;
    const hr = Math.floor(min / 60);
    const remM = min % 60;
    return remM ? `冷卻 ${hr}時${remM}分` : `冷卻 ${hr}時`;
  }

  function maskPartyCode(code) {
    const c = String(code || '').trim();
    if (!c) return '—';
    if (c.length < 8) return '••••';
    return `${c.slice(0, 4)}••••${c.slice(-4)}`;
  }

  function readPartyCodeFromDom() {
    const els = Array.from(document.querySelectorAll('div, p, span, li, section'))
      .filter(el => !inPanel(el) && isVisible(el));
    for (const el of els) {
      if (el.children && el.children.length > 6) continue;
      const t = spacedText(el);
      if (t.length > 140 || !t.includes('隊伍邀請碼')) continue;
      const m = t.match(/隊伍邀請碼\s*[:：]?\s*([A-Za-z0-9]{12})\b/);
      if (m) return m[1].toUpperCase();
    }
    return '';
  }

  function readCurrentMapNameFromDom() {
    const els = Array.from(document.querySelectorAll('div, p, span, header, h1, h2, h3'))
      .filter(el => !inPanel(el) && isVisible(el));
    for (const el of els) {
      if (el.children && el.children.length > 6) continue;
      const t = spacedText(el);
      const m = t.match(/目前地圖\s+([^\s]+(?:\s*[^\s]+)?)/);
      if (m) return norm(m[1]).replace(/\s*(重生|排行榜).*$/, '').trim();
    }
    return '';
  }

  function isOnPartyPage() {
    if (document.querySelector('button[data-action*="partyLeave"], #copyPartyCode, #partyCode, #joinParty')) return true;
    return !!(findButton('離開隊伍') || findButton('建立隊伍') || findButton('加入隊伍'));
  }

  function isOnMapPage() {
    if (document.getElementById('openBossRespawn') || document.getElementById('worldGroup')) return true;
    return Array.from(document.querySelectorAll('summary, h1, h2, h3, h4, button'))
      .some(el => !inPanel(el) && isVisible(el) && /挑戰首領/.test(norm(el.textContent)));
  }

  async function ensureTopNavPage(pageName, checkFn, timeoutMs = 6000) {
    if (checkFn()) return true;
    const navBtn = findTopNavBtn(pageName);
    if (!navBtn) throw new Error(`找不到頂部導覽按鈕「${pageName}」`);
    bossClickSafe(navBtn);
    const ok = await bossWait(checkFn, timeoutMs, 220);
    if (!ok) throw new Error(`切換至「${pageName}」頁面逾時`);
    await bossSleep(350);
    return true;
  }

  function findMatchingEnemiesInSync(data, boss) {
    const arr = Array.isArray(data?.enemies) ? data.enemies : [];
    if (!arr.length || !boss) return [];
    const hits = [];
    for (const e of arr) {
      if (!e || typeof e !== 'object') continue;
      const eMob = String(e.mob || e.mobId || e.monsterId || e.id || e.key || '');
      const eName = String(e.name || e.mobName || e.label || '');
      const hp = Number(e.hp ?? e.currentHp ?? e.curHp ?? NaN);
      const maxHp = Number(e.maxHp ?? e.mhp ?? NaN);
      const matched = (boss.mob && eMob && eMob === boss.mob) ||
        (boss.name && eName && textMatchesBossName(eName, boss.name));
      if (matched) {
        hits.push({
          hp: Number.isFinite(hp) ? hp : null,
          maxHp: Number.isFinite(maxHp) ? maxHp : null,
          alive: e.dead === true ? false : (Number.isFinite(hp) ? hp > 0 : true)
        });
      }
    }
    return hits;
  }

  function extractBossRowsFromSync(data) {
    const serverTime = Number(data?.serverTime) || Date.now();
    const char = data?.character || {};
    const cooldowns = char.bossCooldowns && typeof char.bossCooldowns === 'object' ? char.bossCooldowns : {};
    const challenges = char.bossChallenges && typeof char.bossChallenges === 'object' ? char.bossChallenges : {};
    const respawns = Array.isArray(data?.bossRespawns) ? data.bossRespawns : [];
    const timers = data?.bossTimers && typeof data.bossTimers === 'object' ? data.bossTimers : {};
    const party = data?.party || null;
    const inParty = !!(party && party.code);
    const members = inParty && Array.isArray(party.members) ? party.members : [];
    const myName = state.characterName || char.name || '';
    const leaveMode = settings.boss.leaveMode || (settings.boss.leavePartyBefore ? 'always' : 'never');

    // 若遊戲隊伍公告剛提到某隻首領冷卻（30 分鐘內），提取提示供介面參考
    const noticeObj = party?.notice || null;
    const noticeAt = Number(noticeObj?.at || 0);
    const noticeText = String(noticeObj?.text || '');
    const noticeFresh = noticeAt > 0 && (serverTime - noticeAt) < 30 * 60 * 1000;

    return respawns.map(b => {
      const mob = String(b.mob || '');
      const name = String(b.name || mob);
      const ch = challenges[mob] || {};
      const myCdTs = Number(cooldowns[mob] || 0);
      const myCdRemainMs = Math.max(0, myCdTs - serverTime);
      const partyTimerTs = Number(timers[mob] || 0);
      const partyTimerRemainMs = Math.max(0, partyTimerTs - serverTime);

      // 檢查隊友資料內是否直接暴露冷卻時間欄位
      let mateCdRemainMs = 0;
      let mateCdWho = '';
      if (inParty && members.length) {
        for (const m of members) {
          if (!m || typeof m !== 'object' || (myName && m.name === myName)) continue;
          const mCds = m.bossCooldowns || m.cooldowns || null;
          if (mCds && typeof mCds === 'object') {
            const rem = Math.max(0, Number(mCds[mob] || 0) - serverTime);
            if (rem > mateCdRemainMs) {
              mateCdRemainMs = rem;
              mateCdWho = String(m.name || '隊友');
            }
          }
        }
      }

      const deadlineTs = Number(b.deadline || 0);
      const deadlineRemainMs = Math.max(0, deadlineTs - serverTime);
      // 依實測資料：bossRespawns 對應「重生」機制；spawned=true 代表首領已在場（此時 available 多為 false），
      // spawned=false 且 deadline > serverTime 則通常表示副本/隊員冷卻仍在倒數。
      const instanceWaiting = !b.spawned && deadlineRemainMs > 0;
      const noticeHit = inParty && noticeFresh && noticeText.includes('冷卻') &&
        (textMatchesBossName(noticeText, name) || (b.mapName && noticeText.includes(String(b.mapName))));
      const myReady = myCdRemainMs <= 0;
      const partyCdRemainMs = inParty
        ? Math.max(
            mateCdRemainMs,
            (partyTimerRemainMs > 0 && myReady) ? partyTimerRemainMs : 0,
            (instanceWaiting && myReady) ? deadlineRemainMs : 0
          )
        : 0;
      const partyReady = inParty ? ((partyCdRemainMs <= 0) && !noticeHit) : myReady;
      const partyBlockedReason = (inParty && !partyReady)
        ? (mateCdRemainMs > 0 ? `${mateCdWho} ${formatRemainDuration(mateCdRemainMs)}`
          : partyTimerRemainMs > 0 && myReady ? `隊伍${formatRemainDuration(partyTimerRemainMs)}`
          : instanceWaiting && myReady ? `隊伍冷卻 約${Math.ceil(deadlineRemainMs / 60000)}分`
          : noticeHit ? '近期公告提示冷卻'
          : '隊伍冷卻中')
        : '';
      const canChallenge = (inParty && leaveMode !== 'never') ? myReady : (myReady && partyReady);

      return {
        map: String(b.map || ''),
        mapName: String(b.mapName || ''),
        mob,
        name,
        available: b.available === true,
        spawned: !!b.spawned,
        deadline: Number(b.deadline || 0),
        clears: Number(ch.clears || 0),
        completedAt: Number(ch.completedAt || 0),
        myCdTs,
        myCdRemainMs,
        partyTimerTs,
        partyTimerRemainMs,
        partyCdRemainMs,
        partyBlockedReason,
        mateCdWho,
        myReady,
        partyReady,
        canChallenge
      };
    });
  }

  async function fetchBossSync(opts = {}) {
    const prevCharId = state.characterId ? String(state.characterId) : '';
    const shouldCheckChar = !prevCharId || opts.checkChar === true || (Date.now() - (state.boss.lastCharCheckAt || 0) > 30000);
    let resolvedId = null;
    if (shouldCheckChar) {
      resolvedId = await resolveAccountCharacterId().catch(() => null);
      state.boss.lastCharCheckAt = Date.now();
    }
    const charId = resolvedId || state.characterId;
    if (resolvedId && prevCharId && String(resolvedId) !== prevCharId) {
      state.characterId = resolvedId;
      state.characterName = null;
      state.boss.currentMap = '';
      state.boss.currentMapName = '';
      state.boss.currentMapNameFor = '';
      state.boss.bossReturnMap = '';
      state.boss.inParty = false;
      state.boss.partyCode = '';
      state.boss.partyMembers = [];
      state.boss.partyNoticeText = '';
      state.boss.skillOptions = [];
      state.boss.prevSkillForRestore = null;
    } else if (charId) {
      state.characterId = charId;
    }
    const payload = {
      type: 'sync', fullSync: 1, acceptViewDelta: 1,
      viewAlbum: 1, viewTrade: 1, viewGacha: 1, viewLeanEnemies: 1,
      includeSocial: false, includeBossRespawns: true, includeLeisure: false
    };
    if (charId) payload.characterId = Number(charId) || charId;
    const data = await postGame(payload);

    const b = state.boss;
    const char = data?.character || {};
    if (char.name) {
      state.characterName = char.name;
      if (dom.charEl) dom.charEl.textContent = `角色：${state.characterName}`;
    }
    b.serverTime = Number(data?.serverTime) || Date.now();
    b.syncedAt = Date.now();
    b.currentMap = String(char.map || '');
    b.bossReturnMap = String(char.bossReturnMap || '');
    const domMapName = readCurrentMapNameFromDom();
    if (domMapName) {
      b.currentMapName = domMapName;
      b.currentMapNameFor = b.currentMap;
    }

    const p = data?.party;
    if (p && p.code) {
      b.inParty = true;
      b.partyCode = String(p.code).trim().toUpperCase();
      b.partyLeader = !!p.leader;
      b.partyMembers = Array.isArray(p.members) ? p.members : [];
      b.partyNoticeText = p.notice?.text ? String(p.notice.text) : '';
    } else {
      // 注意：data.accountParty.code 為帳號層級欄位（可能為同帳號其他角色的隊伍或殘留值），
      // 不可用來判定目前角色已在組隊內，避免未組隊時誤顯示 12 碼邀請碼。
      b.inParty = false;
      b.partyCode = '';
      b.partyLeader = false;
      b.partyMembers = [];
      b.partyNoticeText = '';
    }

    // 若暫存的回隊碼屬於別隻角色，或已結束回隊且非手動輸入，自動清空以免介面誤顯他角代碼
    if (b.savedParty) {
      const sp = b.savedParty;
      const wrongChar = sp.characterId && state.characterId && String(sp.characterId) !== String(state.characterId);
      const alreadyBackInThisParty = b.inParty && sp.code === b.partyCode && sp.pendingRejoin;
      const staleNonManual = !b.inParty && !sp.pendingRejoin && sp.source !== 'manual';
      if (wrongChar || staleNonManual) {
        b.savedParty = null;
        saveBossMeta();
      } else if (alreadyBackInThisParty) {
        sp.pendingRejoin = false;
        saveBossMeta();
      }
    }

    b.bossList = extractBossRowsFromSync(data);
    b.error = '';
    return data;
  }

  async function refreshBossStatus(silent = false) {
    if (state.boss.loading) return null;
    state.boss.loading = true;
    if (!silent) {
      state.boss.phaseText = '正在同步 Boss 重生與隊伍狀態…';
      renderBossDash();
    }
    try {
      const data = await fetchBossSync({ checkChar: true });
      scanFourthCastSkillCircles();
      const readyCount = state.boss.bossList.filter(x => x.myReady).length;
      state.boss.phaseText = `已同步 ${state.boss.bossList.length} 隻 Boss（個人可挑戰 ${readyCount} 隻）`;
      if (!silent) {
        addLog(`[巡邏打王] 同步完成：Boss ${state.boss.bossList.length} 隻（個人可打 ${readyCount} 隻），組隊=${state.boss.inParty ? `是${state.boss.partyLeader ? '(隊長)' : '(隊員)'}` : '否'}。`);
      }
      return data;
    } catch (err) {
      state.boss.error = `同步失敗：${err.message}`;
      state.boss.phaseText = state.boss.error;
      if (!silent) addLog(`[巡邏打王] ${state.boss.error}`);
      return null;
    } finally {
      state.boss.loading = false;
      renderBossDash();
      renderNav();
      updateFooterUI();
    }
  }

  function findSameMapTeammateFromDom() {
    const btns = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '一鍵同圖');
    const sameRows = [];
    for (const btn of btns) {
      let card = btn.parentElement;
      for (let d = 0; d < 6 && card && card !== document.body; d++) {
        const txt = spacedText(card);
        if (txt.length > 260) break;
        if (txt.includes('已同圖')) {
          const mLoc = txt.match(/所在地\s+([^\s]+(?:\s*[^\s]+)?)/);
          const mapName = mLoc ? norm(mLoc[1]).replace(/\s*(已同圖|不同地圖|一鍵同圖).*$/, '').trim() : '';
          const mName = txt.match(/^([^\s·・]+)/);
          sameRows.push({
            name: mName ? mName[1] : '',
            mapName
          });
          break;
        }
        card = card.parentElement;
      }
    }
    return sameRows[0] || null;
  }

  async function leavePartyAndSaveCode(syncData) {
    const b = state.boss;
    const p = syncData?.party;
    let code = String(p?.code || '').trim().toUpperCase();
    const isLeader = !!p?.leader;

    if (isLeader && !settings.boss.allowLeaderLeave) {
      throw new Error('目前你是「隊長」，為避免解散隊伍或邀請碼失效，已中止自動退隊（若確認隊員能接手可於進階設定開啟「允許隊長退隊」）。');
    }

    const originMap = String(syncData?.character?.map || b.currentMap || '');
    const myName = state.characterName || syncData?.character?.name || '';
    let originTeammateName = '';
    let originMapName = b.currentMapName || '';

    if (Array.isArray(p?.members)) {
      const sameMate = p.members.find(m => m && m.name && m.name !== myName && m.map && m.map === originMap);
      if (sameMate) originTeammateName = String(sameMate.name);
      else {
        const anyMate = p.members.find(m => m && m.name && m.name !== myName);
        if (anyMate) originTeammateName = String(anyMate.name);
      }
    }

    b.phaseText = '正在進入「隊伍」記錄邀請碼並退隊…';
    renderBossDash();
    await ensureTopNavPage('隊伍', isOnPartyPage, 6000);

    if (!/^[A-Za-z0-9]{12}$/.test(code)) {
      code = readPartyCodeFromDom();
    }
    if (!/^[A-Za-z0-9]{12}$/.test(code)) {
      throw new Error('無法讀取有效的 12 碼隊伍邀請碼，為保護隊伍已取消自動退隊');
    }

    const domSame = findSameMapTeammateFromDom();
    if (domSame) {
      if (!originTeammateName && domSame.name) originTeammateName = domSame.name;
      if (!originMapName && domSame.mapName) originMapName = domSame.mapName;
    }

    // 退隊前立刻寫入 localStorage（綁定目前角色 ID 與 source='leave'），確保不混到他角組隊碼
    b.savedParty = {
      code,
      source: 'leave',
      characterId: state.characterId != null ? String(state.characterId) : '',
      characterName: myName,
      originMap,
      originMapName,
      originTeammateName,
      leader: isLeader,
      savedAt: Date.now(),
      pendingRejoin: true
    };
    saveBossMeta();
    addLog(`[巡邏打王] 已記下原隊伍邀請碼（${maskPartyCode(code)}）${originMapName ? `・原圖「${originMapName}」` : ''}${originTeammateName ? `・同圖隊友「${originTeammateName}」` : ''}。`);

    const leaveBtn = document.querySelector('button[data-action*="partyLeave"], [role="button"][data-action*="partyLeave"]')
      || findButton('離開隊伍') || findButton('退出隊伍');
    if (!leaveBtn || !isVisible(leaveBtn)) {
      throw new Error('找不到「離開隊伍」按鈕');
    }

    bossClickSafe(leaveBtn);
    await bossSleep(500);

    // 若出現二次確認彈窗則自動確認
    const cf = await bossWait(() => findClickableByText(t => /^(確認離開|確定離開|確認退出|確定退出|確認|確定)$/.test(t)), 1400, 200);
    if (cf) {
      bossClickSafe(cf);
      await bossSleep(500);
    }

    // 驗證已成功離開隊伍（DOM 出現 #partyCode/#joinParty 或 JSON party 為空）
    const t0 = Date.now();
    let verified = false;
    while (Date.now() - t0 < 6000) {
      if (state.boss.stop) return false;
      if (document.getElementById('partyCode') || document.getElementById('joinParty')) {
        verified = true;
        break;
      }
      await sleep(350);
    }
    const post = await fetchBossSync().catch(() => null);
    if (post && post.party && post.party.code) {
      throw new Error('點擊「離開隊伍」後仍偵測在隊伍內，已中止後續動作');
    }
    if (!verified && !post) {
      throw new Error('無法確認是否已成功離開隊伍');
    }
    addLog('[巡邏打王] 已退出原隊伍，改用個人冷卻巡邏 Boss。');
    await bossSleep(500);
    return true;
  }

  function findBossEnterButton(boss) {
    // 優先比對同時包含「mapName」且精準符合「boss.name」的區塊，其次只看「boss.name」
    const goBtns = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '前往');

    let exactBoth = null;
    let exactMap = null;
    let exactName = null;

    for (const btn of goBtns) {
      let cur = btn.parentElement;
      for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
        const txt = spacedText(cur);
        if (txt.length > 260) break;
        const hasName = textMatchesBossName(txt, boss.name);
        const hasMap = boss.mapName ? txt.includes(boss.mapName) : false;
        if (hasName && hasMap) { exactBoth = { btn, txt }; break; }
        if (hasMap && !exactMap) exactMap = { btn, txt };
        if (hasName && !exactName) exactName = { btn, txt };
        cur = cur.parentElement;
      }
      if (exactBoth) break;
    }
    return exactBoth || exactMap || exactName || null;
  }

  function findBossMonsterSlot(bossName) {
    const slots = Array.from(document.querySelectorAll('button[id^="monster-slot-"], [role="button"][id^="monster-slot-"]'))
      .filter(el => !inPanel(el) && isVisible(el));
    return slots.find(el => textMatchesBossName(el.textContent || '', bossName)) || null;
  }

  function parseTwLogTimestamp(txt, refNowMs = Date.now()) {
    const m = String(txt || '').match(/(上午|下午)?\s*(\d{1,2}):(\d{2}):(\d{2})/);
    if (!m) return null;
    const ap = m[1] || '';
    let hh = parseInt(m[2], 10);
    const mm = parseInt(m[3], 10);
    const ss = parseInt(m[4], 10);
    if (!Number.isFinite(hh) || !Number.isFinite(mm) || !Number.isFinite(ss)) return null;
    if (ap === '下午' && hh < 12) hh += 12;
    if (ap === '上午' && hh === 12) hh = 0;
    const d = new Date(refNowMs);
    d.setHours(hh, mm, ss, 0);
    let ts = d.getTime();
    if (ts - refNowMs > 12 * 3600 * 1000) ts -= 24 * 3600 * 1000;
    else if (refNowMs - ts > 12 * 3600 * 1000) ts += 24 * 3600 * 1000;
    return ts;
  }

  function findFreshBossKillLog(bossName, sinceMs) {
    const reText = `擊殺首領：${bossName}`;
    const seen = new Set();
    const nodes = Array.from(document.querySelectorAll('div, p, li, span'))
      .filter(el => !inPanel(el) && isVisible(el) && (!el.children || el.children.length <= 2));
    const now = Date.now();
    for (const el of nodes) {
      const t = spacedText(el);
      if (t.length > 100 || !t.includes(reText) || !textMatchesBossName(t, bossName)) continue;
      if (seen.has(t)) continue;
      seen.add(t);
      const ts = parseTwLogTimestamp(t, now);
      if (ts != null && ts >= sinceMs - 3000) {
        return { text: t, ts };
      }
    }
    return null;
  }

  function getActiveGameLogFilter() {
    const btns = Array.from(document.querySelectorAll('button[data-log-filter]'))
      .filter(el => !inPanel(el) && isVisible(el));
    const onBtn = btns.find(el => {
      if (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true') return true;
      if (el.classList.contains('active') || el.classList.contains('on') || el.classList.contains('selected')) return true;
      return false;
    });
    return onBtn ? String(onBtn.getAttribute('data-log-filter') || '') : '';
  }

  function switchGameLogFilter(targetFilter) {
    if (!targetFilter) return false;
    const btn = Array.from(document.querySelectorAll(`button[data-log-filter="${targetFilter}"]`))
      .find(el => !inPanel(el) && isVisible(el));
    if (!btn) return false;
    if (getActiveGameLogFilter() === targetFilter) return true;
    try {
      bossClickSafe(btn);
      return true;
    } catch (_) {
      return false;
    }
  }

  function getBossSkillCharKey() {
    if (state.characterId) return `id:${String(state.characterId)}`;
    if (state.characterName) return `name:${String(state.characterName)}`;
    return 'default';
  }

  function getBossSkillConfigForChar(charKey = getBossSkillCharKey()) {
    const map = settings.boss.skillByChar;
    const entry = map && typeof map === 'object' ? map[charKey] : null;
    return {
      bossSkill: entry?.bossSkill ? String(entry.bossSkill) : '',
      returnSkill: entry?.returnSkill ? String(entry.returnSkill) : '',
      restoreAfter: entry?.restoreAfter !== false
    };
  }

  function setBossSkillConfigForChar(patch, charKey = getBossSkillCharKey()) {
    if (!settings.boss.skillByChar || typeof settings.boss.skillByChar !== 'object') {
      settings.boss.skillByChar = {};
    }
    const cur = getBossSkillConfigForChar(charKey);
    settings.boss.skillByChar[charKey] = {
      bossSkill: patch.bossSkill != null ? String(patch.bossSkill) : cur.bossSkill,
      returnSkill: patch.returnSkill != null ? String(patch.returnSkill) : cur.returnSkill,
      restoreAfter: patch.restoreAfter != null ? !!patch.restoreAfter : cur.restoreAfter
    };
    saveSettings();
  }

  function scanFourthCastSkillCircles() {
    const btns = Array.from(document.querySelectorAll('button[data-fourth-cast], [role="button"][data-fourth-cast]'))
      .filter(el => !inPanel(el) && isVisible(el));
    const list = [];
    const seen = new Set();
    for (const el of btns) {
      const key = String(el.getAttribute('data-fourth-cast') || '').trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const rawText = norm(el.getAttribute('aria-label') || el.textContent || '');
      const label = rawText.replace(/^施放\s*/, '').trim() || key;
      const cls = typeof el.className === 'string' ? el.className : '';
      const active = (
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('aria-selected') === 'true' ||
        el.getAttribute('data-active') === 'true' ||
        el.getAttribute('data-selected') === 'true' ||
        /(^|\s|-|_)(active|selected|current|equipped|on)(\s|$|-|_)/i.test(cls)
      );
      list.push({ key, label, rawText, active, el });
    }
    if (list.length) {
      state.boss.skillOptions = list.map(({ key, label, rawText }) => ({ key, label, rawText }));
    }
    return list;
  }

  function readCurrentMainAttackSkillFromDom() {
    const nodes = Array.from(document.querySelectorAll('div, p, span, label, dt, strong, b, td, th'))
      .filter(el => !inPanel(el) && isVisible(el));
    for (const el of nodes) {
      if (el.children && el.children.length > 4) continue;
      const t = spacedText(el);
      if (!t || t.length > 36) continue;
      if (t === '主攻') {
        let box = el.parentElement;
        for (let depth = 0; depth < 2 && box && box !== document.body; depth++) {
          const sibs = Array.from(box.children || []).filter(c => c !== el && !c.contains(el) && isVisible(c));
          for (const s of sibs) {
            const st = spacedText(s).replace(/^主攻\s*/, '').trim();
            if (st && st !== '主攻' && st.length <= 24) return st;
          }
          box = box.parentElement;
        }
      } else {
        const m = t.match(/^主攻\s+(.+)$/);
        if (m && m[1] && m[1].length <= 24) return norm(m[1]);
      }
    }
    return '';
  }

  function findSkillCircleByKeyOrLabel(target, circlesOverride = null) {
    if (!target) return null;
    const circles = circlesOverride || scanFourthCastSkillCircles();
    const byKey = circles.find(c => c.key === target);
    if (byKey) return byKey;
    const byLabel = circles.find(c => c.label === target || c.rawText === target);
    if (byLabel) return byLabel;
    return circles.find(c => target.includes(c.label) || c.label.includes(target)) || null;
  }

  function detectCurrentMainSkillCircle(targetKeyToExclude = '') {
    const circles = scanFourthCastSkillCircles();
    // 1. 優先檢查圓圈按鈕本身的高亮／啟用屬性
    const activeCircle = circles.find(c => c.active);
    if (activeCircle) return { key: activeCircle.key, label: activeCircle.label, source: 'circle-active' };

    // 2. 讀取主畫面「主攻」標籤旁的技能名稱並反查圓圈
    const domName = readCurrentMainAttackSkillFromDom();
    if (domName) {
      const matched = findSkillCircleByKeyOrLabel(domName, circles);
      if (matched) return { key: matched.key, label: matched.label, source: 'dom-main-label' };
      return { key: '', label: domName, source: 'dom-main-text' };
    }

    // 3. 若畫面僅有 2 顆圓圈，排除打王目標圓圈後的另一顆即為原主攻
    if (targetKeyToExclude && circles.length === 2) {
      const other = circles.find(c => c.key !== targetKeyToExclude && c.label !== targetKeyToExclude);
      if (other) return { key: other.key, label: other.label, source: 'two-circle-deduce' };
    }
    return null;
  }

  function captureOriginMainSkillBeforePatrol() {
    const charKey = getBossSkillCharKey();
    const cfg = getBossSkillConfigForChar(charKey);
    if (!cfg.bossSkill || !cfg.restoreAfter) return null;

    if (cfg.returnSkill) {
      const pinned = findSkillCircleByKeyOrLabel(cfg.returnSkill);
      const rec = { key: pinned?.key || cfg.returnSkill, label: pinned?.label || cfg.returnSkill, charKey, source: 'manual-return' };
      state.boss.prevSkillForRestore = rec;
      return rec;
    }

    const detected = detectCurrentMainSkillCircle(cfg.bossSkill);
    if (detected && (detected.key || detected.label)) {
      const rec = { key: detected.key, label: detected.label, charKey, source: detected.source };
      state.boss.prevSkillForRestore = rec;
      addLog(`[巡邏打王] 已記住出發前主攻技能「${rec.label || rec.key}」（來源：${rec.source}）。`);
      return rec;
    }
    return null;
  }

  async function switchBossMainSkillBeforeFight(bossName = '') {
    const charKey = getBossSkillCharKey();
    const cfg = getBossSkillConfigForChar(charKey);
    if (!cfg.bossSkill) return false;

    const target = findSkillCircleByKeyOrLabel(cfg.bossSkill);
    if (!target || !target.el) {
      addLog(`[巡邏打王] 提醒：找不到已設定的打王技能「${cfg.bossSkill}」（可能不在目前畫面圓圈內），維持原主攻。`);
      return false;
    }

    if (cfg.restoreAfter && !state.boss.prevSkillForRestore) {
      if (cfg.returnSkill) {
        const pinned = findSkillCircleByKeyOrLabel(cfg.returnSkill);
        state.boss.prevSkillForRestore = { key: pinned?.key || cfg.returnSkill, label: pinned?.label || cfg.returnSkill, charKey, source: 'manual-return' };
      } else {
        const detected = detectCurrentMainSkillCircle(target.key);
        if (detected && (detected.key || detected.label) && detected.key !== target.key) {
          state.boss.prevSkillForRestore = { key: detected.key, label: detected.label, charKey, source: detected.source };
          addLog(`[巡邏打王] 已記住出發前主攻技能「${detected.label || detected.key}」${bossName ? `（打 ${bossName} 前・${detected.source}）` : ''}。`);
        } else if (!detected) {
          addLog('[巡邏打王] 提醒：無法自動辨識出發前主攻技能，若打完需還原請於「打完還原成」指定練功技能。');
        }
      }
    }

    const curNow = detectCurrentMainSkillCircle('');
    if (curNow && curNow.key === target.key) {
      return false;
    }

    bossClickSafe(target.el);
    await bossSleep(300);
    addLog(`[巡邏打王] 已切換打王主攻技能 →「${target.label}」（${target.key}）。`);
    return true;
  }

  async function restoreBossMainSkillAfterPatrol() {
    const charKey = state.boss.prevSkillForRestore?.charKey || getBossSkillCharKey();
    const cfg = getBossSkillConfigForChar(charKey);
    if (!cfg.restoreAfter) {
      state.boss.prevSkillForRestore = null;
      return false;
    }

    let prev = state.boss.prevSkillForRestore;
    if (!prev && cfg.bossSkill && cfg.returnSkill) {
      prev = { key: cfg.returnSkill, label: cfg.returnSkill, charKey, source: 'manual-return' };
    }
    if (!prev) {
      if (cfg.bossSkill) {
        addLog('[巡邏打王] 未記錄到出發前主攻技能（且未指定「打完還原成」），略過技能還原。');
      }
      return false;
    }

    // 確保在主控台畫面（使用不受 stop 中斷的短等待，確保手動停止也能順利還原）
    if (!document.getElementById('start') || !isVisible(document.getElementById('start'))) {
      const homeNav = findTopNavBtn('主控台');
      if (homeNav) {
        try { bossClickSafe(homeNav); } catch (_) { /* ignore */ }
        const t0 = Date.now();
        while (Date.now() - t0 < 3000) {
          if (document.getElementById('start') && isVisible(document.getElementById('start'))) break;
          await sleep(200);
        }
      }
    }

    let target = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      target = findSkillCircleByKeyOrLabel(prev.key || prev.label);
      if (target && target.el) break;
      await sleep(350);
    }

    if (!target || !target.el) {
      addLog(`[巡邏打王] 提醒：打完後找不到原本主攻技能「${prev.label || prev.key}」圓圈，請手動確認。`);
      state.boss.prevSkillForRestore = null;
      return false;
    }

    bossClickSafe(target.el);
    await sleep(350);
    state.boss.prevSkillForRestore = null;
    addLog(`[巡邏打王] 已還原原本主攻技能 →「${target.label}」。`);
    return true;
  }

  function isPlayerDeadOnDom() {
    if (findClickableByText(t => /^(立即復活|復活|返回村莊|回到村莊|原地復活)$/.test(t))) return true;
    const hpZeroRe = /HP\s*\[\s*0\s*\//;
    const hpEls = Array.from(document.querySelectorAll('div, span, p'))
      .filter(el => !inPanel(el) && isVisible(el) && (!el.children || el.children.length <= 2));
    return hpEls.some(el => hpZeroRe.test(spacedText(el)));
  }

  async function leaveBossMapIfInside(bossMapId = '') {
    const escBtn = document.querySelector('button[data-action*="escapeBoss"], [role="button"][data-action*="escapeBoss"]')
      || findButton('離開首領地圖');
    if (!escBtn || !isVisible(escBtn)) return false;

    const startBtn = document.getElementById('start');
    if (startBtn && isVisible(startBtn) && norm(startBtn.textContent).includes('暫停掛機')) {
      bossClickSafe(startBtn);
      await bossSleep(350);
    }

    addLog(`[巡邏打王] 點擊「離開首領地圖」（遊戲將返回 bossReturnMap=${state.boss.bossReturnMap || '未知'}）。`);
    bossClickSafe(escBtn);
    await bossSleep(600);
    const cf = await bossWait(() => findClickableByText(t => /^(確認離開|確定離開|確認|確定)$/.test(t)), 900, 200);
    if (cf) { bossClickSafe(cf); await bossSleep(500); }

    await bossWait(() => !document.querySelector('button[data-action*="escapeBoss"]') && !findButton('離開首領地圖'), 4500, 250);
    const sync = await fetchBossSync().catch(() => null);
    if (sync && bossMapId && sync.character?.map === bossMapId) {
      addLog(`[巡邏打王] 提醒：離開首領地圖後仍偵測位於 ${bossMapId}。`);
    }
    return true;
  }

  function findWorldTravelGoBtn(destSel) {
    let cur = destSel.parentElement;
    for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
      if (cur.tagName === 'DETAILS' && /挑戰首領/.test(norm(cur.textContent || ''))) return null;
      const btn = Array.from(cur.querySelectorAll('button, [role="button"]')).find(el => {
        if (inPanel(el) || !isVisible(el)) return false;
        const det = el.closest('details');
        if (det && /挑戰首領/.test(norm(det.querySelector('summary')?.textContent || ''))) return false;
        return norm(el.textContent) === '前往';
      });
      if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') return btn;
      cur = cur.parentElement;
    }
    return null;
  }

  function matchDestOption(destSel, targetMapId, targetMapName) {
    const opts = Array.from(destSel.options || []);
    const byId = opts.find(o => String(o.value || '').trim() === targetMapId);
    if (byId) return byId;
    const want = norm(targetMapName);
    if (want) {
      return opts.find(o => norm(o.textContent) === want) || null;
    }
    return null;
  }

  async function travelToMapByUi(targetMapId, targetMapName = '') {
    if (!targetMapId) return { ok: false, reason: '無原地圖 ID' };
    state.boss.phaseText = `正在返回出發原地圖：${targetMapName || targetMapId}…`;
    renderBossDash();
    await ensureTopNavPage('地圖', isOnMapPage, 6000);

    // 1. 優先嘗試城鎮／快捷按鈕 [data-world-map]
    const quickBtn = Array.from(document.querySelectorAll(`[data-world-map="${targetMapId}"]`))
      .find(el => !inPanel(el) && isVisible(el) && !el.disabled);
    if (quickBtn) {
      bossClickSafe(quickBtn);
      await bossSleep(500);
      const cf = await bossWait(() => findClickableByText(t => /^(確認前往|確定前往|確認移動|確定移動|確認|確定)$/.test(t)), 900, 200);
      if (cf) {
        const dlgTxt = norm(cf.closest('[role="dialog"], dialog')?.textContent || '');
        if (/商城點數|點數/.test(dlgTxt)) {
          return { ok: false, reason: '偵測到需花費點數確認，已中止自動傳送' };
        }
        bossClickSafe(cf);
      }
      await bossSleep(900);
      const s = await fetchBossSync().catch(() => null);
      if (s?.character?.map === targetMapId) return { ok: true, via: 'quick' };
    }

    // 2. 改走世界地圖選單：#worldGroup -> #worldRegion -> #worldDestination + 前往
    const gSel = document.getElementById('worldGroup');
    const rSel = document.getElementById('worldRegion');
    const dSel = document.getElementById('worldDestination');
    if (!dSel) return { ok: false, reason: '找不到 #worldDestination 選單' };

    const selectAndGo = async () => {
      const goBtn = findWorldTravelGoBtn(dSel);
      if (!goBtn) return { ok: false, reason: '找不到世界地圖旁的「前往」按鈕' };
      bossClickSafe(goBtn);
      await bossSleep(500);
      const cf = await bossWait(() => findClickableByText(t => /^(確認前往|確定前往|確認移動|確定移動|確認|確定)$/.test(t)), 1000, 200);
      if (cf) {
        const dlgTxt = norm(cf.closest('[role="dialog"], dialog')?.textContent || '');
        if (/商城點數|點數/.test(dlgTxt)) {
          return { ok: false, reason: '偵測到需花費點數確認，已中止自動傳送' };
        }
        bossClickSafe(cf);
        await bossSleep(500);
      }
      const t0 = Date.now();
      while (Date.now() - t0 < 5000) {
        if (state.boss.stop) return { ok: false, reason: '使用者停止' };
        const s = await fetchBossSync().catch(() => null);
        if (s?.character?.map === targetMapId) return { ok: true, via: 'worldSelect' };
        await bossSleep(500);
      }
      return { ok: false, reason: `點擊前往後尚未確認抵達 ${targetMapId}` };
    };

    const cached = state.boss.mapRouteCache?.[targetMapId];
    if (cached && gSel && rSel) {
      gSel.value = cached.g;
      gSel.dispatchEvent(new Event('change', { bubbles: true }));
      await bossSleep(150);
      rSel.value = cached.r;
      rSel.dispatchEvent(new Event('change', { bubbles: true }));
      await bossSleep(150);
    }

    let opt = matchDestOption(dSel, targetMapId, targetMapName);
    if (opt) {
      dSel.value = opt.value;
      dSel.dispatchEvent(new Event('input', { bubbles: true }));
      dSel.dispatchEvent(new Event('change', { bubbles: true }));
      await bossSleep(180);
      return selectAndGo();
    }

    const gOpts = gSel ? Array.from(gSel.options || []) : [];
    for (const go of gOpts) {
      if (state.boss.stop) return { ok: false, reason: '使用者停止' };
      gSel.value = go.value;
      gSel.dispatchEvent(new Event('input', { bubbles: true }));
      gSel.dispatchEvent(new Event('change', { bubbles: true }));
      await bossSleep(160);
      const rOpts = rSel ? Array.from(rSel.options || []) : [{ value: '' }];
      for (const ro of (rOpts.length ? rOpts : [{ value: '' }])) {
        if (state.boss.stop) return { ok: false, reason: '使用者停止' };
        if (rSel && ro.value !== '') {
          rSel.value = ro.value;
          rSel.dispatchEvent(new Event('input', { bubbles: true }));
          rSel.dispatchEvent(new Event('change', { bubbles: true }));
          await bossSleep(150);
        }
        opt = matchDestOption(dSel, targetMapId, targetMapName);
        if (opt) {
          state.boss.mapRouteCache[targetMapId] = { g: go.value, r: ro.value, d: opt.value };
          dSel.value = opt.value;
          dSel.dispatchEvent(new Event('input', { bubbles: true }));
          dSel.dispatchEvent(new Event('change', { bubbles: true }));
          await bossSleep(180);
          return selectAndGo();
        }
      }
    }

    const samples = Array.from(dSel.options || []).slice(0, 6).map(o => `${o.value}=${norm(o.textContent)}`).join('、');
    addLog(`[巡邏打王] 地圖選單找不到原地圖（id=${targetMapId}，name=${targetMapName || '無'}；選單樣本：${samples || '無'}）。`);
    return { ok: false, reason: '地圖選單找不到對應原地圖' };
  }

  async function resumeAfkOnMainScreen() {
    if (!settings.boss.resumeAfk) return;
    state.boss.phaseText = '正在切回主畫面恢復掛機…';
    renderBossDash();
    if (!document.getElementById('start') || !isVisible(document.getElementById('start'))) {
      const homeNav = findTopNavBtn('主控台');
      if (homeNav) {
        try { bossClickSafe(homeNav); } catch (_) { /* ignore */ }
        await bossWait(() => document.getElementById('start') && isVisible(document.getElementById('start')), 4500, 220);
      }
    }
    const sBtn = document.getElementById('start');
    if (sBtn && isVisible(sBtn) && norm(sBtn.textContent).includes('開始掛機')) {
      bossClickSafe(sBtn);
      await bossSleep(350);
      addLog('[巡邏打王] 已自動按下「開始掛機」。');
    }
  }

  async function enterAndFightOneBoss(boss) {
    const b = state.boss;
    const startTs = Date.now();
    b.currentTarget = boss.name;
    b.phaseText = `前往地圖挑戰：${boss.name}（${boss.mapName}）`;
    renderBossDash();

    // 1. 切到「地圖」並展開「挑戰首領」
    await ensureTopNavPage('地圖', isOnMapPage, 6000);
    const detailsList = Array.from(document.querySelectorAll('details')).filter(d => !inPanel(d));
    for (const d of detailsList) {
      const sum = d.querySelector('summary');
      if (sum && /挑戰首領/.test(norm(sum.textContent)) && !d.open) {
        bossClickSafe(sum);
        await bossSleep(350);
      }
    }
    await bossSleep(250);

    // 2. 尋找該 Boss 的「前往」按鈕
    const match = await bossWait(() => findBossEnterButton(boss), 3000, 250);
    if (!match) {
      return { status: 'skip', reason: '地圖上找不到對應「前往」按鈕', elapsedSec: 0 };
    }
    if (match.btn.disabled || match.btn.getAttribute('aria-disabled') === 'true') {
      return { status: 'skip', reason: '前往按鈕停用（冷卻中或未解鎖）', elapsedSec: 0 };
    }
    if (/冷卻|尚需/.test(match.txt) && !/可挑戰/.test(match.txt)) {
      return { status: 'skip', reason: '地圖顯示冷卻中', elapsedSec: 0 };
    }

    // 3. 讀取開打前基線數據（不使用地圖頁的隱藏戰鬥紀錄！）
    const beforeSync = await fetchBossSync().catch(() => null);
    if (beforeSync?.party?.code) {
      return { status: 'abort_party', reason: '偵測目前仍在組隊內，為避免影響隊伍已中止進入首領地圖', elapsedSec: 0 };
    }
    const beforeCh = beforeSync?.character?.bossChallenges?.[boss.mob] || {};
    const clearsBefore = Number(beforeCh.clears ?? boss.clears ?? 0);
    const completedBefore = Number(beforeCh.completedAt ?? boss.completedAt ?? 0);
    const cdBefore = Number(beforeSync?.character?.bossCooldowns?.[boss.mob] ?? boss.myCdTs ?? 0);
    const enterAttemptMs = Date.now();

    // 4. 點擊「前往」進入 Boss 地圖
    bossClickSafe(match.btn);
    addLog(`[巡邏打王] 進入「${boss.mapName}」挑戰 ${boss.name}（基線 clears=${clearsBefore}）…`);

    const entered = await bossWait(() => {
      if (document.querySelector('button[data-action*="escapeBoss"]') || findButton('離開首領地圖')) return true;
      const mn = readCurrentMapNameFromDom();
      if (mn && boss.mapName && mn.includes(boss.mapName)) return true;
      return false;
    }, 7000, 250);

    if (!entered) {
      const checkSync = await fetchBossSync().catch(() => null);
      if (checkSync?.character?.map !== boss.map) {
        const pNotice = checkSync?.party?.notice?.text || '';
        const partyBlocked = /無法進入|冷卻/.test(pNotice);
        return {
          status: partyBlocked ? 'party_blocked' : 'skip',
          reason: partyBlocked ? `隊伍冷卻阻擋：${pNotice.slice(0, 60)}` : '點擊前往後未進入首領地圖（可能冷卻中）',
          elapsedSec: Math.round((Date.now() - startTs) / 1000)
        };
      }
    }

    await bossSleep(800);

    // 4.5 依設定切換到「系統」精簡紀錄分頁，避免「擊殺首領」訊息被小怪攻擊洗掉
    let switchedSysLog = false;
    if (settings.boss.autoSystemLog) {
      switchedSysLog = switchGameLogFilter('system');
      if (switchedSysLog) {
        addLog('[巡邏打王] 已切至「系統」紀錄分頁監測擊殺訊息。');
        await bossSleep(180);
      }
    }

    // 4.8 依角色設定切換打王主攻技能（並自動記住原技能供打完還原）
    await switchBossMainSkillBeforeFight(boss.name).catch(() => {});

    // 5. 進圖後再檢查並嘗試選取 Boss 目標槽位，接著按「開始掛機」
    const slotNow = await bossWait(() => findBossMonsterSlot(boss.name), 2200, 250);
    if (slotNow) {
      try { bossClickSafe(slotNow); } catch (_) { /* ignore */ }
      await bossSleep(250);
    } else {
      addLog(`[巡邏打王] 提醒：目前可見的怪物槽位未直接看到「${boss.name}」（可能在小怪列之外），仍先啟動掛機並改以伺服器狀態監控。`);
    }

    const startBtn = document.getElementById('start');
    if (startBtn && isVisible(startBtn) && norm(startBtn.textContent).includes('開始掛機')) {
      bossClickSafe(startBtn);
      await bossSleep(350);
    }

    // 6. 監控戰鬥直到伺服器確認擊殺／死亡／逾時／使用者停止（嚴防假擊殺與假略過）
    const maxMs = Math.max(60, Number(settings.boss.fightTimeoutSec || 180)) * 1000;
    let seenAlive = !!slotNow;
    let missingCount = 0;
    let tick = 0;
    let lastHpTxt = '';

    while (Date.now() - startTs < maxMs) {
      if (b.stop) {
        return { status: 'stopped', reason: '使用者手動停止', elapsedSec: Math.round((Date.now() - startTs) / 1000) };
      }
      tick++;
      const elapsedSec = Math.round((Date.now() - startTs) / 1000);
      b.phaseText = `戰鬥中：${boss.name}（已 ${elapsedSec} 秒${lastHpTxt ? `・${lastHpTxt}` : seenAlive ? '・目標在場' : '・搜尋目標'}）`;
      renderBossDashLiveText();

      if (isPlayerDeadOnDom()) {
        return { status: 'died', reason: '偵測到角色死亡／HP歸零', elapsedSec };
      }

      // 保持掛機開啟 & 若 Boss 出現在可見槽位則鎖定
      const sBtn = document.getElementById('start');
      if (sBtn && isVisible(sBtn) && norm(sBtn.textContent).includes('開始掛機')) {
        try { bossClickSafe(sBtn); } catch (_) { /* ignore */ }
      }

      const curSlot = findBossMonsterSlot(boss.name);
      if (curSlot) {
        if (!seenAlive) {
          try { bossClickSafe(curSlot); } catch (_) { /* ignore */ }
        }
        seenAlive = true;
        missingCount = 0;
      } else {
        missingCount++;
      }

      if (settings.boss.autoSystemLog && !switchedSysLog && tick <= 3) {
        switchedSysLog = switchGameLogFilter('system');
      }

      const freshLog = findFreshBossKillLog(boss.name, enterAttemptMs);
      const shouldSync = !!freshLog || (seenAlive && missingCount >= 2) || (tick % 3 === 0) || (!seenAlive && missingCount >= 6);

      if (shouldSync) {
        const s = await fetchBossSync().catch(() => null);
        if (s) {
          const chNow = s.character?.bossChallenges?.[boss.mob] || {};
          const clearsNow = Number(chNow.clears || 0);
          const completedNow = Number(chNow.completedAt || 0);
          const cdNow = Number(s.character?.bossCooldowns?.[boss.mob] || 0);
          const sTime = Number(s.serverTime) || Date.now();
          const entryNow = Array.isArray(s.bossRespawns) ? s.bossRespawns.find(x => x.mob === boss.mob) : null;
          const enemyHits = findMatchingEnemiesInSync(s, boss);
          const aliveEnemy = enemyHits.find(e => e.alive);
          if (aliveEnemy) {
            seenAlive = true;
            missingCount = 0;
            if (aliveEnemy.hp != null && aliveEnemy.maxHp > 0) {
              lastHpTxt = `HP ${Math.round((aliveEnemy.hp / aliveEnemy.maxHp) * 100)}%`;
            }
          }

          // 嚴格伺服器擊殺判定：clears 增加 / completedAt 更新 / 個人冷卻剛啟動
          const killedByClears = clearsNow > clearsBefore;
          const killedByTime = completedNow > completedBefore;
          const killedByCd = cdNow > sTime && cdNow > cdBefore && (!aliveEnemy);

          if (killedByClears || killedByTime || killedByCd) {
            const byTag = killedByClears ? `clears ${clearsBefore}→${clearsNow}`
              : killedByTime ? 'completedAt更新'
              : '個人冷卻啟動';
            await bossSleep(1200);
            return {
              status: 'killed',
              reason: `確認擊殺（${byTag}・累計 ${clearsNow} 次）`,
              elapsedSec: Math.round((Date.now() - startTs) / 1000)
            };
          }

          // 若戰鬥文字紀錄出現「進圖後新時間戳」的擊殺訊息，但伺服器資料尚未刷新，再多等一次 confirm sync 防止假擊殺
          if (freshLog && !aliveEnemy && !curSlot) {
            await bossSleep(1500);
            const confirmS = await fetchBossSync().catch(() => null);
            if (confirmS) {
              const cfCh = confirmS.character?.bossChallenges?.[boss.mob] || {};
              const cfCd = Number(confirmS.character?.bossCooldowns?.[boss.mob] || 0);
              const cfTime = Number(confirmS.serverTime) || Date.now();
              const cfAlive = findMatchingEnemiesInSync(confirmS, boss).find(e => e.alive);
              if (cfAlive) {
                addLog(`[巡邏打王] 偵測到新擊殺文字但伺服器仍顯示 ${boss.name} 存活，繼續戰鬥。`);
                seenAlive = true;
                missingCount = 0;
              } else if (Number(cfCh.clears || 0) > clearsBefore || Number(cfCh.completedAt || 0) > completedBefore || cfCd > cfTime) {
                return {
                  status: 'killed',
                  reason: `確認擊殺（紀錄＋伺服器複核・累計 ${Number(cfCh.clears || clearsNow)} 次）`,
                  elapsedSec: Math.round((Date.now() - startTs) / 1000)
                };
              } else {
                addLog(`[巡邏打王] 提醒：看見「${freshLog.text}」但伺服器 clears/冷卻尚未變動，繼續觀察以免提早離圖。`);
              }
            }
          }

          // 嚴格略過判定：必須「從未見過 Boss 存活」且已超過 ~30 秒，且「個人冷卻已生效」或「spawned=false 且 available=false」
          if (!seenAlive && missingCount >= 12 && !aliveEnemy) {
            if (cdNow > sTime) {
              return {
                status: 'skip',
                reason: `個人冷卻中（剩 ${formatRemainDuration(cdNow - sTime).replace(/^冷卻\s*/, '')}）`,
                elapsedSec: Math.round((Date.now() - startTs) / 1000)
              };
            }
            if (entryNow && entryNow.spawned === false && Number(entryNow.deadline || 0) > sTime) {
              return {
                status: 'skip',
                reason: `首領待重生倒數中（約 ${Math.ceil((Number(entryNow.deadline) - sTime) / 60000)} 分）`,
                elapsedSec: Math.round((Date.now() - startTs) / 1000)
              };
            }
          }
        }
      }

      if (!(await bossSleep(2500))) {
        return { status: 'stopped', reason: '使用者手動停止', elapsedSec: Math.round((Date.now() - startTs) / 1000) };
      }
    }

    return {
      status: 'timeout',
      reason: `超過上限 ${Math.round(maxMs / 1000)} 秒未確認擊殺（seenAlive=${seenAlive}, miss=${missingCount}${lastHpTxt ? `, ${lastHpTxt}` : ''}）`,
      elapsedSec: Math.round((Date.now() - startTs) / 1000)
    };
  }

  function pickMajorityMapFromMembers(members, myName, originMap = '') {
    if (!Array.isArray(members) || !members.length) return null;
    const buckets = {};
    for (const m of members) {
      if (!m || typeof m !== 'object') continue;
      if (m.self === true || (myName && m.name === myName)) continue;
      const mapId = String(m.map || '').trim();
      if (!mapId) continue;
      if (!buckets[mapId]) {
        buckets[mapId] = { mapId, count: 0, autoCount: 0, hasLeader: false, isOrigin: mapId === originMap, names: [] };
      }
      buckets[mapId].count++;
      if (m.auto) buckets[mapId].autoCount++;
      if (m.leader) buckets[mapId].hasLeader = true;
      if (m.name) buckets[mapId].names.push(String(m.name));
    }
    const ranked = Object.values(buckets).sort((a, b) =>
      (b.count - a.count) ||
      (b.autoCount - a.autoCount) ||
      (Number(b.isOrigin) - Number(a.isOrigin)) ||
      (Number(b.hasLeader) - Number(a.hasLeader))
    );
    if (!ranked.length) return null;
    return { best: ranked[0], ranked };
  }

  function scanPartyDomCards() {
    const btns = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '一鍵同圖');
    const cards = [];
    for (const btn of btns) {
      const usable = !btn.disabled && btn.getAttribute('data-disabled') !== 'true' && btn.getAttribute('aria-disabled') !== 'true';
      let card = btn.parentElement;
      let info = null;
      for (let d = 0; d < 6 && card && card !== document.body; d++) {
        const txt = spacedText(card);
        if (txt.length > 260) break;
        if (txt.includes('所在地') && !txt.includes('目前所在地')) {
          const mLoc = txt.match(/所在地\s+([^\s]+(?:\s*[^\s]+)?)/);
          const mapName = mLoc ? norm(mLoc[1]).replace(/\s*(已同圖|不同地圖|一鍵同圖|目前所在地).*$/, '').trim() : '';
          const mName = txt.match(/^([^\s·・]+)/);
          info = {
            btn,
            usable,
            name: mName ? mName[1] : '',
            mapName,
            isSame: txt.includes('已同圖'),
            isAuto: txt.includes('掛機中'),
            txt
          };
          break;
        }
        card = card.parentElement;
      }
      if (info) cards.push(info);
    }
    return cards;
  }

  function findTeammateSameMapBtn(targetNames = [], targetMapName = '', useMajorityDom = false) {
    const cards = scanPartyDomCards();
    if (!cards.length) return null;
    const usable = cards.filter(c => c.usable);
    if (!usable.length) return null;

    const nameList = Array.isArray(targetNames) ? targetNames.filter(Boolean) : (targetNames ? [targetNames] : []);
    for (const nm of nameList) {
      const hit = usable.find(c => c.name === nm || c.txt.includes(nm));
      if (hit) return { btn: hit.btn, mapName: hit.mapName, mateName: hit.name, source: 'json-mate' };
    }
    if (targetMapName) {
      const hit = usable.find(c => c.mapName && c.mapName === targetMapName) ||
        usable.find(c => c.txt.includes(targetMapName));
      if (hit) return { btn: hit.btn, mapName: hit.mapName, mateName: hit.name, source: 'map-name' };
    }
    if (useMajorityDom) {
      const groups = {};
      for (const c of cards) {
        if (!c.mapName) continue;
        if (!groups[c.mapName]) groups[c.mapName] = { mapName: c.mapName, count: 0, autoCount: 0, usableCard: null };
        groups[c.mapName].count++;
        if (c.isAuto) groups[c.mapName].autoCount++;
        if (c.usable && !groups[c.mapName].usableCard) groups[c.mapName].usableCard = c;
      }
      const ranked = Object.values(groups).sort((a, b) => (b.count - a.count) || (b.autoCount - a.autoCount));
      const summary = ranked.map(g => `${g.mapName} ${g.count}人`).join('、');
      const pick = ranked.find(g => g.usableCard);
      if (pick) {
        return {
          btn: pick.usableCard.btn,
          mapName: pick.mapName,
          mateName: pick.usableCard.name,
          source: 'dom-majority',
          summary
        };
      }
    }
    return null;
  }

  async function rejoinSavedParty(opts = {}) {
    const b = state.boss;
    const sp = getActiveSavedPartyForChar() || b.savedParty;
    if (!sp || !sp.code || !/^[A-Za-z0-9]{12}$/.test(sp.code)) {
      if (!opts.silent) addLog('[巡邏打王] 沒有已暫存的 12 碼隊伍邀請碼，略過回隊。');
      return { ok: false, reason: '無暫存邀請碼' };
    }

    const wasBusy = b.busy;
    if (!wasBusy) {
      b.busy = true;
      b.stop = false;
    }
    b.phaseText = `正在回到原隊伍（${maskPartyCode(sp.code)}）…`;
    renderBossDash();

    try {
      await leaveBossMapIfInside().catch(() => {});

      const preSync = await fetchBossSync().catch(() => null);
      let joined = false;
      if (preSync?.party?.code) {
        if (String(preSync.party.code).trim().toUpperCase() === sp.code) {
          joined = true;
          addLog(`[巡邏打王] 已在原隊伍內（${maskPartyCode(sp.code)}）。`);
        } else {
          throw new Error(`目前已在其他隊伍（${maskPartyCode(preSync.party.code)}），不自動覆蓋`);
        }
      }

      if (!joined) {
        await ensureTopNavPage('隊伍', isOnPartyPage, 6000);
        const inp = await bossWait(() => document.getElementById('partyCode'), 4000, 200);
        const joinBtn = document.getElementById('joinParty') || findButton('加入隊伍');
        if (!inp || !joinBtn) throw new Error('找不到隊伍邀請碼輸入框 (#partyCode) 或加入按鈕 (#joinParty)');

        setInputValue(inp, sp.code);
        await bossSleep(300);
        bossClickSafe(joinBtn);
        await bossSleep(650);

        const joinedDom = await bossWait(() => document.getElementById('copyPartyCode') || findButton('離開隊伍'), 5000, 250);
        const postSync = await fetchBossSync().catch(() => null);
        if (postSync?.party?.code && String(postSync.party.code).trim().toUpperCase() === sp.code) {
          joined = true;
        } else if (joinedDom && !document.getElementById('partyCode')) {
          joined = true;
        } else {
          const errCand = Array.from(document.querySelectorAll('[role="alert"], .error, p, div'))
            .filter(el => !inPanel(el) && isVisible(el) && (!el.children || el.children.length <= 2))
            .map(el => norm(el.textContent))
            .find(t => t.length >= 4 && t.length <= 80 && /已滿|找不到|無效|錯誤|失敗|無法加入/.test(t));
          throw new Error(errCand || '未能成功加入原隊伍（可能隊伍已滿或邀請碼失效）');
        }
      }

      sp.pendingRejoin = false;
      if (sp.source !== 'manual') {
        b.savedParty = null;
      }
      saveBossMeta();
      addLog(`[巡邏打王] 已成功回到原隊伍（${maskPartyCode(sp.code)}）！`);

      const retMode = settings.boss.returnMapMode || (settings.boss.returnOriginMap ? 'majority' : 'off');
      if (retMode !== 'off') {
        const curSync = await fetchBossSync().catch(() => null);
        const myCurMap = String(curSync?.character?.map || '');
        const myName = state.characterName || curSync?.character?.name || '';
        const members = Array.isArray(curSync?.party?.members) ? curSync.party.members : [];

        let targetMapId = '';
        let targetMapName = '';
        let targetMates = [];
        let distText = '';
        let useDomMajority = false;

        if (retMode === 'majority') {
          const maj = pickMajorityMapFromMembers(members, myName, sp.originMap);
          if (maj && maj.best) {
            targetMapId = maj.best.mapId;
            targetMates = maj.best.names;
            distText = maj.ranked.map(g => `${g.mapId === sp.originMap && sp.originMapName ? sp.originMapName : g.mapId}:${g.count}人`).join('、');
          } else {
            useDomMajority = true;
          }
        } else if (retMode === 'origin' && sp.originMap) {
          targetMapId = sp.originMap;
          targetMapName = sp.originMapName || '';
          targetMates = sp.originTeammateName
            ? [sp.originTeammateName]
            : members.filter(x => x && x.map === sp.originMap && x.name !== myName).map(x => String(x.name || '')).filter(Boolean);
        }

        if (targetMapId && myCurMap && myCurMap === targetMapId) {
          addLog(`[巡邏打王] 目前已在${retMode === 'majority' ? '最多隊友所在地圖' : '出發原圖'}（${distText || targetMapName || targetMapId}），無須換圖。`);
        } else if (targetMapId || useDomMajority) {
          b.phaseText = retMode === 'majority' ? '正在判斷最多隊友地圖並一鍵同圖…' : '正在一鍵同圖回到原練功圖…';
          renderBossDash();
          await ensureTopNavPage('隊伍', isOnPartyPage, 5000).catch(() => {});
          await bossSleep(350);
          const pick = findTeammateSameMapBtn(targetMates, targetMapName, retMode === 'majority');
          if (pick && pick.btn) {
            bossClickSafe(pick.btn);
            await bossSleep(950);
            const afterMapSync = await fetchBossSync().catch(() => null);
            const movedTo = String(afterMapSync?.character?.map || '');
            const distNote = pick.summary || distText || '';
            addLog(`[巡邏打王] 已點擊「一鍵同圖」跟隨「${pick.mateName || '隊友'}」前往「${pick.mapName || targetMapName || targetMapId}」${distNote ? `（分佈：${distNote}）` : ''}${movedTo ? ` → 目前 map=${movedTo}` : ''}。`);
          } else {
            addLog(`[巡邏打王] 提醒：${retMode === 'majority' ? '找不到可點擊的最多隊友地圖「一鍵同圖」按鈕（可能已同圖）' : `原地圖「${targetMapName || targetMapId}」找不到可按的「一鍵同圖」隊友`}。`);
          }
        }
      }

      await resumeAfkOnMainScreen();

      b.phaseText = '已完成回原隊並恢復掛機';
      return { ok: true };
    } catch (err) {
      if (b.savedParty) {
        b.savedParty.pendingRejoin = true;
      } else {
        b.savedParty = { ...sp, pendingRejoin: true };
      }
      saveBossMeta();
      const msg = err?.message || String(err);
      b.phaseText = `回隊失敗：${msg}（已保留邀請碼）`;
      addLog(`[巡邏打王] 回原隊失敗：${msg}。邀請碼 ${maskPartyCode(sp.code)} 已保留，可點「立即回原隊」重試。`);
      return { ok: false, reason: msg };
    } finally {
      if (!wasBusy) b.busy = false;
      renderBossDash();
      renderNav();
      updateFooterUI();
    }
  }

  function clearBossLoopTimer() {
    if (state.boss.loopTimer) {
      clearTimeout(state.boss.loopTimer);
      state.boss.loopTimer = null;
    }
    state.boss.nextRunAt = 0;
  }

  function stopBossPatrol() {
    clearBossLoopTimer();
    if (state.boss.running) {
      state.boss.stop = true;
      state.boss.running = false;
      state.boss.phaseText = '正在停止巡邏…';
      addLog('[巡邏打王] 收到停止指令，將於當前步驟收尾後停止。');
      setStatus('正在停止 Boss 巡邏…');
    } else {
      state.boss.phaseText = '巡邏已停止';
    }
    renderModuleBar();
    renderBossDash();
    updateFooterUI();
  }

  async function runOneBossPatrolRound() {
    const b = state.boss;
    const cfg = settings.boss;
    b.busy = true;
    b.currentTarget = '';
    b.error = '';
    let leftPartyThisRound = false;
    let killedCount = 0;
    let skippedCount = 0;
    let diedFlag = false;
    let lastBossMapId = '';
    const prevLogFilter = getActiveGameLogFilter();

    try {
      b.phaseText = '正在檢查目標 Boss 冷卻與隊伍狀態…';
      renderBossDash();
      const syncData = await fetchBossSync({ checkChar: true });
      const allBosses = b.bossList || [];
      if (!allBosses.length) throw new Error('未能讀到 Boss 重生清單');

      const bossMapIds = new Set(allBosses.map(x => x.map).filter(Boolean));
      const startMapId = String(syncData?.character?.map || b.currentMap || '');
      const inBossMapAtStart = !!(document.querySelector('button[data-action*="escapeBoss"]') || findButton('離開首領地圖') || bossMapIds.has(startMapId));
      const soloOriginMap = inBossMapAtStart ? '' : startMapId;
      const soloOriginMapName = inBossMapAtStart
        ? ''
        : (readCurrentMapNameFromDom() || (b.currentMapNameFor === soloOriginMap ? b.currentMapName : ''));

      const selectedSet = new Set(cfg.selectedMobs || []);
      const targets = allBosses.filter(x => selectedSet.has(x.mob));
      if (!targets.length) throw new Error('請先勾選至少 1 隻目標 Boss');

      // 退隊前先依「個人冷卻」篩選，避免無王可打時白白退隊
      const eligible = targets.filter(x => x.myReady);
      if (!eligible.length) {
        const msg = `勾選的 ${targets.length} 隻 Boss 目前皆在個人冷卻中，暫不動作。`;
        b.phaseText = msg;
        addLog(`[巡邏打王] ${msg}`);
        setStatus(msg);
        return { killedCount: 0, skippedCount: targets.length, leftParty: false, died: false };
      }

      // 出發前趁仍在主畫面先記錄原本主攻技能（切到隊伍／地圖頁後主畫面會暫時隱藏）
      b.prevSkillForRestore = null;
      captureOriginMainSkillBeforePatrol();

      addLog(`[巡邏打王] 開始巡邏（${b.inParty ? '組隊中・一律先記碼退隊再打王' : `單人模式${soloOriginMap ? `・出發地圖 ${soloOriginMapName || soloOriginMap}` : ''}`}）：預計挑戰 ${eligible.map(x => x.name).join('、')}（共 ${eligible.length} 隻）。`);

      if (b.inParty) {
        leftPartyThisRound = await leavePartyAndSaveCode(syncData);
        const postLeaveSync = await fetchBossSync().catch(() => null);
        if (!leftPartyThisRound || postLeaveSync?.party?.code || b.inParty) {
          throw new Error('未能確認完全退出原隊伍，為避免影響隊伍已中止巡邏');
        }
      }

      for (let i = 0; i < eligible.length; i++) {
        if (b.stop) break;
        const bossRef = eligible[i];
        const freshBoss = b.bossList.find(x => x.mob === bossRef.mob) || bossRef;

        if (!freshBoss.myReady && cfg.skipOnCooldown) {
          skippedCount++;
          pushBossHistory({ mob: freshBoss.mob, name: freshBoss.name, mapName: freshBoss.mapName, status: 'skip', reason: formatRemainDuration(freshBoss.myCdRemainMs), elapsedSec: 0 });
          addLog(`[巡邏打王] 略過 ${freshBoss.name}（${formatRemainDuration(freshBoss.myCdRemainMs)}）。`);
          continue;
        }

        setStatus(`巡邏 (${i + 1}/${eligible.length})：${freshBoss.name}`, i, eligible.length);
        const res = await enterAndFightOneBoss(freshBoss);
        lastBossMapId = freshBoss.map;

        if (res.status === 'abort_party') {
          addLog(`[巡邏打王] 🛡️ ${res.reason}`);
          break;
        }
        if (res.status === 'party_blocked') {
          skippedCount++;
          pushBossHistory({ mob: freshBoss.mob, name: freshBoss.name, mapName: freshBoss.mapName, status: 'skip', reason: res.reason, elapsedSec: res.elapsedSec });
          addLog(`[巡邏打王] ⏭ 隊伍冷卻阻擋略過 ${freshBoss.name}：${res.reason}`);
        } else if (res.status === 'killed') {
          killedCount++;
          pushBossHistory({ mob: freshBoss.mob, name: freshBoss.name, mapName: freshBoss.mapName, status: 'killed', reason: res.reason, elapsedSec: res.elapsedSec });
          addLog(`[巡邏打王] ✅ ${freshBoss.name} 擊殺成功（${res.elapsedSec}s）！`);
        } else if (res.status === 'skip') {
          skippedCount++;
          pushBossHistory({ mob: freshBoss.mob, name: freshBoss.name, mapName: freshBoss.mapName, status: 'skip', reason: res.reason, elapsedSec: res.elapsedSec });
          addLog(`[巡邏打王] ⏭ 略過 ${freshBoss.name}：${res.reason}`);
        } else if (res.status === 'died') {
          diedFlag = true;
          pushBossHistory({ mob: freshBoss.mob, name: freshBoss.name, mapName: freshBoss.mapName, status: 'died', reason: res.reason, elapsedSec: res.elapsedSec });
          addLog(`[巡邏打王] ⚠️ ${freshBoss.name} 戰鬥中疑似死亡，中止本輪巡邏並嘗試收尾！`);
          break;
        } else if (res.status === 'timeout') {
          skippedCount++;
          pushBossHistory({ mob: freshBoss.mob, name: freshBoss.name, mapName: freshBoss.mapName, status: 'timeout', reason: res.reason, elapsedSec: res.elapsedSec });
          addLog(`[巡邏打王] ⏱ ${freshBoss.name} 逾時未擊殺：${res.reason}`);
        } else if (res.status === 'stopped') {
          addLog(`[巡邏打王] 已於挑戰 ${freshBoss.name} 時停止。`);
          break;
        }

        if (i + 1 < eligible.length && !b.stop) {
          await bossSleep(1000);
        }
      }

      await leaveBossMapIfInside(lastBossMapId).catch(() => {});

      let rejoinOk = null;
      let soloReturnOk = null;
      if (leftPartyThisRound && cfg.rejoinAfterPatrol && (!b.stop || diedFlag)) {
        const rj = await rejoinSavedParty({ silent: false });
        rejoinOk = rj.ok;
      } else if (!leftPartyThisRound && !b.inParty && (!b.stop || diedFlag)) {
        if (cfg.soloReturnOriginMap && soloOriginMap) {
          const afterExitSync = await fetchBossSync().catch(() => null);
          const curMapId = String(afterExitSync?.character?.map || b.currentMap || '');
          if (curMapId && curMapId !== soloOriginMap) {
            addLog(`[巡邏打王] 離開首領地圖後位於 ${curMapId}，自動切回出發原地圖「${soloOriginMapName || soloOriginMap}」…`);
            const tr = await travelToMapByUi(soloOriginMap, soloOriginMapName).catch(err => ({ ok: false, reason: err?.message || String(err) }));
            soloReturnOk = tr.ok;
            if (tr.ok) {
              addLog(`[巡邏打王] 已透過地圖選單返回原地圖「${soloOriginMapName || soloOriginMap}」（${tr.via}）。`);
            } else {
              addLog(`[巡邏打王] 提醒：無法自動返回原地圖「${soloOriginMapName || soloOriginMap}」（${tr.reason}）。`);
            }
          } else {
            soloReturnOk = true;
          }
        }
        await resumeAfkOnMainScreen();
      }

      const restoredSkill = await restoreBossMainSkillAfterPatrol().catch(() => false);

      const summary = `本輪完成：擊殺 ${killedCount} 隻｜略過/逾時 ${skippedCount} 隻${rejoinOk === true ? '｜已回原隊' : rejoinOk === false ? '｜回隊失敗(已留碼)' : soloReturnOk === true ? '｜已回原圖' : soloReturnOk === false ? '｜回原圖失敗' : ''}${restoredSkill ? '｜已還原技能' : ''}`;
      b.phaseText = summary;
      setStatus(summary, 1, 1);
      addLog(`[巡邏打王] ${summary}`);
      return { killedCount, skippedCount, leftParty: leftPartyThisRound, died: diedFlag, rejoinOk };
    } catch (err) {
      const msg = err?.message || String(err);
      b.error = msg;
      b.phaseText = `巡邏中止：${msg}`;
      addLog(`[巡邏打王] 中止：${msg}`);
      setStatus(`巡邏中止：${msg}`);
      if (leftPartyThisRound && settings.boss.rejoinAfterPatrol && !b.stop) {
        await leaveBossMapIfInside(lastBossMapId).catch(() => {});
        await rejoinSavedParty({ silent: false }).catch(() => {});
      }
      return { killedCount, skippedCount, leftParty: leftPartyThisRound, died: diedFlag, error: msg };
    } finally {
      if (state.boss.prevSkillForRestore) {
        try { await restoreBossMainSkillAfterPatrol(); } catch (_) { /* ignore */ }
      }
      if (settings.boss.autoSystemLog && prevLogFilter && prevLogFilter !== 'system') {
        try { switchGameLogFilter(prevLogFilter); } catch (_) { /* ignore */ }
      }
      b.currentTarget = '';
      b.busy = false;
      renderBossDash();
      renderBossLog();
      renderNav();
      updateFooterUI();
    }
  }

  async function startBossPatrol() {
    const b = state.boss;
    const cfg = settings.boss;
    if (b.running || b.busy) return;
    if (state.running || state.ex.running || state.ex.busy) {
      window.alert('目前有其他作業（比價／交易所自動交易）正在執行，請先停止再開始巡邏。');
      return;
    }
    if (!cfg.selectedMobs.length) {
      window.alert('請先勾選至少 1 隻要巡邏的 Boss（可點「只選可打」或手動勾選）。');
      return;
    }

    clearBossLoopTimer();
    b.stop = false;
    b.running = true;
    renderModuleBar();
    renderBossDash();
    updateFooterUI();

    const mode = cfg.patrolMode === 'loop' ? 'loop' : 'once';
    const res = await runOneBossPatrolRound();

    if (mode === 'loop' && !b.stop && !res.died && b.running) {
      const waitMin = Math.max(5, Number(cfg.loopIntervalMin || 10));
      b.nextRunAt = Date.now() + waitMin * 60 * 1000;
      b.phaseText = `常駐模式待機中：約 ${waitMin} 分鐘後再次檢查`;
      addLog(`[巡邏打王] 已排程於 ${new Date(b.nextRunAt).toLocaleTimeString('zh-TW', { hour12: false })} 執行下一輪檢查。`);
      b.loopTimer = setTimeout(async function nextCycle() {
        b.loopTimer = null;
        if (!b.running || b.stop) return;
        const r = await runOneBossPatrolRound();
        if (!b.running || b.stop || r.died) {
          b.running = false;
          renderModuleBar();
          renderBossDash();
          updateFooterUI();
          return;
        }
        const mins = Math.max(5, Number(settings.boss.loopIntervalMin || 10));
        b.nextRunAt = Date.now() + mins * 60 * 1000;
        b.phaseText = `常駐模式待機中：約 ${mins} 分鐘後再次檢查`;
        renderBossDash();
        b.loopTimer = setTimeout(nextCycle, mins * 60 * 1000);
      }, waitMin * 60 * 1000);
      renderBossDash();
      updateFooterUI();
      return;
    }

    b.running = false;
    b.stop = false;
    renderModuleBar();
    renderBossDash();
    updateFooterUI();
  }

  function renderBossDashLiveText() {
    const el = dom.views?.boss_dash;
    if (!el) return;
    const pEl = el.querySelector('[data-boss-live-phase]');
    if (pEl) pEl.textContent = state.boss.phaseText || '';
  }

  function renderBossDash() {
    const el = dom.views?.boss_dash;
    if (!el) return;
    const b = state.boss;
    const cfg = settings.boss;
    const sp = getActiveSavedPartyForChar();
    const list = b.bossList || [];
    const selectedSet = new Set(cfg.selectedMobs || []);
    const readyCount = list.filter(x => x.myReady).length;
    const selCount = list.filter(x => selectedSet.has(x.mob)).length;
    const selReadyCount = list.filter(x => selectedSet.has(x.mob) && x.myReady).length;

    const filtered = list.filter(x => {
      if (cfg.filterMode === 'ready') return x.myReady;
      if (cfg.filterMode === 'selected') return selectedSet.has(x.mob);
      return true;
    });

    const activeCode = b.inParty ? b.partyCode : (sp?.code || '');
    const codeLabel = b.inParty
      ? '目前隊伍邀請碼（12碼）'
      : (sp?.code ? '暫存回隊碼（目前未組隊）' : '隊伍邀請碼（12碼）');
    const codeShown = activeCode
      ? (b.showCodePlain ? activeCode : maskPartyCode(activeCode))
      : '未組隊';
    const retMode = cfg.returnMapMode || (cfg.returnOriginMap ? 'majority' : 'off');
    const busyAttr = (b.running || b.busy) ? 'disabled' : '';

    el.innerHTML = `
      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <div style="display:flex;align-items:center;gap:6px">
            <strong>巡邏打 Boss</strong>
            ${b.running ? '<span class="hub-tag exact">巡邏中</span>' : b.inParty ? `<span class="hub-tag near">組隊中${b.partyLeader ? '(隊長)' : ''}</span>` : '<span class="hub-tag">單人狀態</span>'}
          </div>
          <button type="button" class="hub-btn-sm active" data-boss-act="refresh" ${b.loading || b.busy ? 'disabled' : ''}>${b.loading ? '同步中…' : '刷新狀態'}</button>
        </div>

        <div data-boss-live-phase style="font-size:11.5px;color:${b.error ? 'var(--danger)' : 'var(--muted)'};line-height:1.5;margin-bottom:8px">
          ${escapeHtml(b.phaseText)}
        </div>

        <div style="background:var(--surface-2);border-radius:10px;padding:8px 10px;font-size:11.5px;line-height:1.6">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
            <span style="color:var(--muted)">${escapeHtml(codeLabel)}</span>
            <strong style="font-family:${activeCode ? 'ui-monospace,Menlo,monospace' : 'inherit'};color:${activeCode ? 'var(--accent)' : 'var(--muted)'}">${escapeHtml(codeShown)}</strong>
          </div>
          ${sp?.originMapName ? `<div style="font-size:10.5px;color:var(--muted)">原地圖：${escapeHtml(sp.originMapName)}${sp.originTeammateName ? `（同圖隊友：${escapeHtml(sp.originTeammateName)}）` : ''}</div>` : ''}
          ${sp?.pendingRejoin && !b.inParty ? `<div style="font-size:10.5px;color:var(--warn);margin-top:2px">⚠️ 偵測到尚未回到原隊伍，可按下方「立即回原隊」。</div>` : ''}
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px">
            ${activeCode ? `<button type="button" class="hub-btn-sm" data-boss-act="toggle-code">${b.showCodePlain ? '隱藏' : '顯示'}</button>` : ''}
            ${activeCode ? `<button type="button" class="hub-btn-sm" data-boss-act="copy-code">複製</button>` : ''}
            <button type="button" class="hub-btn-sm" data-boss-act="edit-code" ${busyAttr}>手動填碼</button>
            ${sp?.code ? `<button type="button" class="hub-btn-sm danger" data-boss-act="clear-code" ${busyAttr}>清除</button>` : ''}
            ${(!b.inParty && sp?.code) ? `<button type="button" class="hub-btn-sm active" style="margin-left:auto;background:var(--accent);color:var(--accent-text);border-color:transparent" data-boss-act="rejoin" ${b.busy ? 'disabled' : ''}>立即回原隊</button>` : ''}
          </div>
        </div>

        ${b.inParty ? `<div style="font-size:10px;color:var(--muted);margin-top:6px;line-height:1.45">說明：已依實測同步「隊伍副本冷卻」（<code>bossRespawns</code> 倒數）；隊冷期間本人可打的王會標示「隊冷·退隊可打」。</div>` : ''}
        ${b.partyNoticeText ? `<div style="font-size:10.5px;color:var(--warn);margin-top:5px;line-height:1.45">隊伍提示：${escapeHtml(b.partyNoticeText)}</div>` : ''}
      </div>

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <span class="hub-section-title">打王換技能（依角色記憶）</span>
          <button type="button" class="hub-btn-sm" data-boss-act="scan-skills" ${busyAttr}>抓取圓圈</button>
        </div>
        ${(() => {
          const ck = getBossSkillCharKey();
          const sc = getBossSkillConfigForChar(ck);
          const opts = Array.isArray(b.skillOptions) ? b.skillOptions : [];
          const hasSavedNotInOpts = sc.bossSkill && !opts.some(o => o.key === sc.bossSkill || o.label === sc.bossSkill);
          const hasRetNotInOpts = sc.returnSkill && !opts.some(o => o.key === sc.returnSkill || o.label === sc.returnSkill);
          return `
            <div class="hub-setting-row">
              <span>打王主攻（${escapeHtml(state.characterName || '目前角色')}）</span>
              <select class="hub-select" data-boss-skill-sel ${busyAttr}>
                <option value="" ${!sc.bossSkill ? 'selected' : ''}>不切換</option>
                ${hasSavedNotInOpts ? `<option value="${escapeHtml(sc.bossSkill)}" selected>${escapeHtml(sc.bossSkill)}（已存）</option>` : ''}
                ${opts.map(o => `<option value="${escapeHtml(o.key)}" ${sc.bossSkill === o.key ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
              </select>
            </div>
            <div class="hub-setting-row">
              <span>打完還原原本主攻</span>
              <button type="button" class="hub-btn-sm ${sc.restoreAfter ? 'active' : ''}" data-boss-skill-restore ${busyAttr}>${sc.restoreAfter ? '開啟' : '關閉'}</button>
            </div>
            ${sc.restoreAfter ? `
              <div class="hub-setting-row">
                <span>打完還原成</span>
                <select class="hub-select" data-boss-skill-ret ${busyAttr}>
                  <option value="" ${!sc.returnSkill ? 'selected' : ''}>自動偵測出發前主攻</option>
                  ${hasRetNotInOpts ? `<option value="${escapeHtml(sc.returnSkill)}" selected>${escapeHtml(sc.returnSkill)}（已存）</option>` : ''}
                  ${opts.map(o => `<option value="${escapeHtml(o.key)}" ${sc.returnSkill === o.key ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
                </select>
              </div>
            ` : ''}
            <div style="font-size:10px;color:var(--muted);line-height:1.45">
              ${opts.length ? `已抓到 ${opts.length} 顆圓圈：${opts.map(o => escapeHtml(o.label)).join('、')}` : '尚未抓到畫面圓圈，可先切回遊戲主畫面點「抓取圓圈」。'}
              ${b.prevSkillForRestore ? `<br><span style="color:var(--accent)">暫存還原技能：${escapeHtml(b.prevSkillForRestore.label || b.prevSkillForRestore.key)}</span>` : ''}
            </div>
          `;
        })()}
      </div>

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;cursor:pointer" data-boss-act="toggle-settings">
          <span class="hub-section-title">巡邏與回隊規則設定</span>
          <span style="font-size:11px;color:var(--accent);font-weight:700">${cfg.settingsOpen ? '收起 ▴' : '展開 ▾'}</span>
        </div>
        ${cfg.settingsOpen ? `
          <div style="margin-top:8px">
            <div class="hub-setting-row">
              <span>組隊保護規則</span>
              <span class="hub-tag exact">一律先記碼退隊再打王</span>
            </div>
            <div class="hub-setting-row">
              <span>允許「隊長」自動退隊</span>
              <button type="button" class="hub-btn-sm ${cfg.allowLeaderLeave ? 'danger' : ''}" data-boss-tgl="allowLeaderLeave">${cfg.allowLeaderLeave ? '允許（小心）' : '防呆禁止'}</button>
            </div>
            <div class="hub-setting-row">
              <span>巡完自動回原隊</span>
              <button type="button" class="hub-btn-sm ${cfg.rejoinAfterPatrol ? 'active' : ''}" data-boss-tgl="rejoinAfterPatrol">${cfg.rejoinAfterPatrol ? '開啟' : '關閉'}</button>
            </div>
            <div class="hub-setting-row">
              <span>回隊後自動換圖</span>
              <select class="hub-select" data-boss-sel="returnMapMode">
                <option value="majority" ${retMode === 'majority' ? 'selected' : ''}>最多隊友所在地圖</option>
                <option value="origin" ${retMode === 'origin' ? 'selected' : ''}>出發前原地圖</option>
                <option value="off" ${retMode === 'off' ? 'selected' : ''}>不自動換圖</option>
              </select>
            </div>
            <div class="hub-setting-row">
              <span>單人打完自動回原地圖</span>
              <button type="button" class="hub-btn-sm ${cfg.soloReturnOriginMap ? 'active' : ''}" data-boss-tgl="soloReturnOriginMap">${cfg.soloReturnOriginMap ? '開啟' : '關閉'}</button>
            </div>
            <div class="hub-setting-row">
              <span>回圖後自動按「開始掛機」</span>
              <button type="button" class="hub-btn-sm ${cfg.resumeAfk ? 'active' : ''}" data-boss-tgl="resumeAfk">${cfg.resumeAfk ? '開啟' : '關閉'}</button>
            </div>
            <div class="hub-setting-row">
              <span>打王時切到「系統」紀錄</span>
              <button type="button" class="hub-btn-sm ${cfg.autoSystemLog ? 'active' : ''}" data-boss-tgl="autoSystemLog">${cfg.autoSystemLog ? '開啟' : '關閉'}</button>
            </div>
            <div class="hub-setting-row">
              <span>單隻 Boss 戰鬥上限</span>
              <select class="hub-select" data-boss-sel="fightTimeoutSec">
                ${[90, 180, 300, 480].map(s => `<option value="${s}" ${Number(cfg.fightTimeoutSec) === s ? 'selected' : ''}>${s} 秒</option>`).join('')}
              </select>
            </div>
            <div class="hub-setting-row">
              <span>執行模式</span>
              <select class="hub-select" data-boss-sel="patrolMode">
                <option value="once" ${cfg.patrolMode === 'once' ? 'selected' : ''}>單輪（打完回隊）</option>
                <option value="loop" ${cfg.patrolMode === 'loop' ? 'selected' : ''}>常駐定時巡邏</option>
              </select>
            </div>
            ${cfg.patrolMode === 'loop' ? `
              <div class="hub-setting-row">
                <span>常駐檢查間隔</span>
                <select class="hub-select" data-boss-sel="loopIntervalMin">
                  ${[5, 10, 15, 30].map(m => `<option value="${m}" ${Number(cfg.loopIntervalMin) === m ? 'selected' : ''}>每 ${m} 分鐘</option>`).join('')}
                </select>
              </div>
            ` : ''}
            <div class="hub-setting-row">
              <span>進階診斷（唯讀）</span>
              <button type="button" class="hub-btn-sm" data-boss-act="probe-api">試查 Boss JSON</button>
            </div>
          </div>
        ` : `<div style="font-size:10.5px;color:var(--muted);margin-top:4px">
          一律退隊單刷・${cfg.rejoinAfterPatrol ? '自動回隊' : '不自動回隊'}・${retMode === 'majority' ? '最多隊友圖' : retMode === 'origin' ? '回原圖' : '不換圖'}・${cfg.soloReturnOriginMap ? '單人回原圖' : '單人不換圖'}・${cfg.patrolMode === 'loop' ? `每${cfg.loopIntervalMin}分定時` : '單輪巡邏'}・上限${cfg.fightTimeoutSec}s
        </div>`}
      </div>

      <div class="hub-section-bar" style="margin-top:6px">
        <span class="hub-section-title">目標 Boss（已選 ${selCount}／個人可打 ${selReadyCount}）</span>
        <div style="display:flex;gap:4px">
          <button type="button" class="hub-btn-sm" data-boss-act="sel-ready" ${busyAttr}>只選可打</button>
          <button type="button" class="hub-btn-sm" data-boss-act="sel-all" ${busyAttr}>全選</button>
          <button type="button" class="hub-btn-sm" data-boss-act="sel-none" ${busyAttr}>清空</button>
        </div>
      </div>

      <div class="hub-seg" style="margin-bottom:8px" data-boss-filter>
        <button type="button" data-val="all" class="${cfg.filterMode === 'all' ? 'active' : ''}">全部 (${list.length})</button>
        <button type="button" data-val="ready" class="${cfg.filterMode === 'ready' ? 'active' : ''}">個人可打 (${readyCount})</button>
        <button type="button" data-val="selected" class="${cfg.filterMode === 'selected' ? 'active' : ''}">已勾選 (${selCount})</button>
      </div>

      ${!list.length ? `
        <div class="hub-empty" style="padding:20px 14px">
          <strong>尚未讀取 Boss 清單</strong>
          點右上「刷新狀態」即可讀取 24 隻首領重生狀態與冷卻。
        </div>
      ` : !filtered.length ? `
        <div class="hub-empty" style="padding:18px 14px">目前篩選下沒有符合的 Boss。</div>
      ` : filtered.map(x => {
        const on = selectedSet.has(x.mob);
        const fighting = b.currentTarget === x.name;
        const badgeCls = x.myReady ? (x.partyReady || !b.inParty ? 'exact' : 'near') : 'none';
        const badgeTxt = x.myReady
          ? (b.inParty && !x.partyReady ? '隊冷·退隊可打' : '可挑戰')
          : formatRemainDuration(x.myCdRemainMs);
        return `
          <div class="hub-card${on ? '' : ' muted-card'}" style="padding:9px 11px;margin-bottom:7px;cursor:pointer;${fighting ? 'border-color:var(--accent)' : ''}" data-boss-card="${escapeHtml(x.mob)}">
            <div class="hub-item-row" style="gap:9px">
              <button type="button" class="hub-check-btn${on ? ' active' : ''}" data-boss-chk="${escapeHtml(x.mob)}" ${busyAttr}>✓</button>
              <div class="hub-item-info">
                <div class="hub-item-name" style="font-size:13px">
                  <span>${escapeHtml(x.name)}</span>
                  ${fighting ? '<span class="hub-tag float">挑戰中</span>' : ''}
                </div>
                <div class="hub-item-sub">${escapeHtml(x.mapName || x.map)}・擊殺 ${x.clears} 次${x.partyBlockedReason ? `・<span style="color:var(--warn)">${escapeHtml(x.partyBlockedReason)}</span>` : ''}${x.spawned && x.myReady ? '・<span style="color:var(--accent)">已重生</span>' : ''}</div>
              </div>
              <span class="hub-tag ${badgeCls}" style="flex:none">${escapeHtml(badgeTxt)}</span>
            </div>
          </div>
        `;
      }).join('')}
    `;

    el.querySelector('[data-boss-act="refresh"]')?.addEventListener('click', () => refreshBossStatus(false));
    el.querySelector('[data-boss-act="scan-skills"]')?.addEventListener('click', () => {
      const found = scanFourthCastSkillCircles();
      if (found.length) {
        addLog(`[巡邏打王] 已抓取 ${found.length} 顆技能圓圈：${found.map(x => `${x.label}(${x.key})`).join('、')}。`);
        setStatus(`已抓到 ${found.length} 顆技能圓圈`);
      } else {
        addLog('[巡邏打王] 目前畫面未找到 data-fourth-cast 技能圓圈（請確認在戰鬥／掛機主畫面）。');
        setStatus('未抓到技能圓圈');
      }
      renderBossDash();
    });
    el.querySelector('[data-boss-skill-sel]')?.addEventListener('change', e => {
      setBossSkillConfigForChar({ bossSkill: e.target.value || '' });
      addLog(`[巡邏打王] 已更新角色「${state.characterName || '目前角色'}」打王主攻技能：${e.target.value || '不切換'}。`);
      renderBossDash();
    });
    el.querySelector('[data-boss-skill-restore]')?.addEventListener('click', () => {
      const cur = getBossSkillConfigForChar();
      setBossSkillConfigForChar({ restoreAfter: !cur.restoreAfter });
      renderBossDash();
    });
    el.querySelector('[data-boss-skill-ret]')?.addEventListener('change', e => {
      setBossSkillConfigForChar({ returnSkill: e.target.value || '' });
      addLog(`[巡邏打王] 已更新角色「${state.characterName || '目前角色'}」打完還原技能：${e.target.value || '自動偵測出發前主攻'}。`);
      renderBossDash();
    });
    el.querySelector('[data-boss-act="probe-api"]')?.addEventListener('click', probeBossRespawnsApi);
    el.querySelector('[data-boss-act="toggle-code"]')?.addEventListener('click', () => {
      b.showCodePlain = !b.showCodePlain;
      renderBossDash();
    });
    el.querySelector('[data-boss-act="copy-code"]')?.addEventListener('click', () => {
      if (!activeCode) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(activeCode).then(() => setStatus('已複製 12 碼隊伍邀請碼'), () => setStatus('複製失敗'));
      }
    });
    el.querySelector('[data-boss-act="edit-code"]')?.addEventListener('click', () => {
      const cur = sp?.code || b.partyCode || '';
      const val = window.prompt('請輸入 12 碼隊伍邀請碼（供巡邏後自動回隊）：', cur);
      if (val == null) return;
      const clean = val.trim().toUpperCase();
      if (!/^[A-Za-z0-9]{12}$/.test(clean)) {
        window.alert('邀請碼格式須為 12 碼英數字。');
        return;
      }
      b.savedParty = {
        ...(b.savedParty || {}),
        code: clean,
        source: 'manual',
        characterId: state.characterId != null ? String(state.characterId) : '',
        characterName: state.characterName || '',
        savedAt: Date.now(),
        pendingRejoin: !b.inParty
      };
      saveBossMeta();
      addLog(`[巡邏打王] 已手動儲存隊伍邀請碼（${maskPartyCode(clean)}）。`);
      renderBossDash();
    });
    el.querySelector('[data-boss-act="clear-code"]')?.addEventListener('click', () => {
      if (!window.confirm('確定清除已暫存的隊伍邀請碼嗎？')) return;
      b.savedParty = null;
      saveBossMeta();
      renderBossDash();
    });
    el.querySelector('[data-boss-act="rejoin"]')?.addEventListener('click', () => rejoinSavedParty({ silent: false }));
    el.querySelector('[data-boss-act="toggle-settings"]')?.addEventListener('click', () => {
      cfg.settingsOpen = !cfg.settingsOpen;
      saveSettings();
      renderBossDash();
    });
    el.querySelectorAll('[data-boss-tgl]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.bossTgl;
        cfg[k] = !cfg[k];
        saveSettings();
        renderBossDash();
      });
    });
    el.querySelectorAll('[data-boss-sel]').forEach(sel => {
      sel.addEventListener('change', () => {
        const k = sel.dataset.bossSel;
        cfg[k] = (k === 'fightTimeoutSec' || k === 'loopIntervalMin') ? Number(sel.value) : sel.value;
        if (k === 'leaveMode') cfg.leavePartyBefore = cfg.leaveMode !== 'never';
        if (k === 'returnMapMode') cfg.returnOriginMap = cfg.returnMapMode !== 'off';
        saveSettings();
        renderBossDash();
      });
    });
    el.querySelector('[data-boss-act="sel-ready"]')?.addEventListener('click', () => {
      cfg.selectedMobs = list.filter(x => x.myReady).map(x => x.mob);
      saveSettings();
      renderBossDash();
      updateFooterUI();
    });
    el.querySelector('[data-boss-act="sel-all"]')?.addEventListener('click', () => {
      cfg.selectedMobs = list.map(x => x.mob);
      saveSettings();
      renderBossDash();
      updateFooterUI();
    });
    el.querySelector('[data-boss-act="sel-none"]')?.addEventListener('click', () => {
      cfg.selectedMobs = [];
      saveSettings();
      renderBossDash();
      updateFooterUI();
    });
    el.querySelectorAll('[data-boss-filter] button').forEach(btn => {
      btn.addEventListener('click', () => {
        cfg.filterMode = btn.dataset.val;
        saveSettings();
        renderBossDash();
      });
    });
    el.querySelectorAll('[data-boss-card]').forEach(card => {
      card.addEventListener('click', () => {
        if (b.running || b.busy) return;
        const mob = card.dataset.bossCard;
        toggleInList(cfg.selectedMobs, mob);
        saveSettings();
        renderBossDash();
        updateFooterUI();
      });
    });
  }

  function renderBossLog() {
    const el = dom.views?.boss_log;
    if (!el) return;
    const hist = state.boss.history || [];
    const killed = hist.filter(h => h.status === 'killed').length;
    const skipped = hist.filter(h => h.status === 'skip' || h.status === 'timeout').length;
    const died = hist.filter(h => h.status === 'died').length;

    el.innerHTML = `
      <div class="hub-kpi-grid">
        <div class="hub-kpi accent"><strong>${killed}</strong><span>擊殺次數</span></div>
        <div class="hub-kpi"><strong>${skipped}</strong><span>略過／逾時</span></div>
        <div class="hub-kpi"><strong>${died}</strong><span>死亡中止</span></div>
      </div>
      <div class="hub-section-bar" style="margin-top:4px">
        <span class="hub-section-title">近期巡邏戰績（最多 100 筆）</span>
        ${hist.length ? `<button type="button" class="hub-btn-sm danger" data-boss-act="clear-hist">清空</button>` : ''}
      </div>
      ${!hist.length ? `<div class="hub-empty" style="padding:24px 12px"><strong>尚無巡邏紀錄</strong>執行一次巡邏後會自動記錄結果與耗時。</div>` : hist.map(h => {
        const cls = h.status === 'killed' ? 'exact' : h.status === 'died' ? 'none' : 'near';
        const lbl = h.status === 'killed' ? '已擊殺' : h.status === 'died' ? '死亡' : h.status === 'timeout' ? '逾時' : '略過';
        const t = new Date(h.at).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        return `
          <div class="hub-card" style="padding:9px 11px;margin-bottom:6px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <strong>${escapeHtml(h.name)} <span style="font-size:11px;font-weight:600;color:var(--muted)">(${escapeHtml(h.mapName || '')})</span></strong>
              <span class="hub-tag ${cls}">${lbl}</span>
            </div>
            <div style="font-size:11px;color:var(--muted);margin-top:3px">
              ${escapeHtml(t)}・耗時 ${h.elapsedSec || 0}s・${escapeHtml(h.reason || '')}
            </div>
          </div>
        `;
      }).join('')}
    `;

    el.querySelector('[data-boss-act="clear-hist"]')?.addEventListener('click', () => {
      if (!window.confirm('確定清空巡邏打王戰績紀錄嗎？')) return;
      state.boss.history = [];
      saveBossHistory();
      renderBossLog();
    });
  }


  /* ==========================================================================
   * 9.79 知識王引擎（本機題庫＋GAS 試算表中繼免 PAT 多人共用＋Gemini 聯網搜尋＋Google 保底）
   * ========================================================================== */
  function normQuizKey(s) {
    return String(s || '')
      .replace(/[\u3000\s]+/g, '')
      .replace(/[，。！？、：；「」『』《》〈〉（）()【】\[\]"'“”‘’?!.,:;—–~～]/g, '')
      .toLowerCase()
      .trim();
  }

  function stripQuizBrackets(s) {
    return normQuizKey(String(s || '').replace(/[《》〈〉「」『』]/g, ''));
  }

  function decodeQuizDefaultRelay() {
    if (_quizBuiltInRelayCache !== null) return _quizBuiltInRelayCache;
    try {
      if (!QUIZ_RELAY_ENC) {
        _quizBuiltInRelayCache = '';
        return '';
      }
      const bin = atob(QUIZ_RELAY_ENC);
      const out = [];
      for (let i = 0; i < bin.length; i++) {
        out.push(String.fromCharCode(bin.charCodeAt(i) ^ QUIZ_RELAY_K.charCodeAt(i % QUIZ_RELAY_K.length)));
      }
      const decoded = out.reverse().join('');
      _quizBuiltInRelayCache = /^https:\/\/script\.(google|googleusercontent)\.com\//i.test(decoded) ? decoded : '';
    } catch (_) {
      _quizBuiltInRelayCache = '';
    }
    return _quizBuiltInRelayCache;
  }

  function hasQuizCustomRelay() {
    return !!String(settings.quiz?.relayUrl || '').trim();
  }

  function getQuizRelayUrl() {
    const custom = String(settings.quiz?.relayUrl || '').trim();
    const raw = custom || decodeQuizDefaultRelay();
    if (!raw) return '';
    if (!/^https:\/\/script\.(google|googleusercontent)\.com\//i.test(raw)) return '';
    return raw;
  }

  function ensureQuizHighlightStyle() {
    if (document.getElementById('szg-quiz-style')) return;
    const style = document.createElement('style');
    style.id = 'szg-quiz-style';
    style.textContent = `
      .szg-quiz-rec-bank {
        outline: 2.5px solid #16a34a !important;
        outline-offset: -2px !important;
        box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.22) !important;
        position: relative !important;
      }
      .szg-quiz-rec-ai {
        outline: 2.5px solid #d97706 !important;
        outline-offset: -2px !important;
        box-shadow: 0 0 0 3px rgba(217, 119, 6, 0.22) !important;
        position: relative !important;
      }
      .szg-quiz-badge {
        display: inline-block;
        margin-left: 8px;
        padding: 1px 7px;
        border-radius: 99px;
        font-size: 11px;
        font-weight: 800;
        line-height: 1.5;
        vertical-align: middle;
        pointer-events: none;
        letter-spacing: 0.02em;
      }
      .szg-quiz-badge.bank {
        background: #16a34a;
        color: #ffffff;
      }
      .szg-quiz-badge.ai {
        background: #d97706;
        color: #ffffff;
      }
    `;
    try { (document.head || document.documentElement).appendChild(style); } catch (_) { /* ignore */ }
  }

  function loadQuizStorage() {
    const qz = state.quiz;
    try {
      const loc = JSON.parse(localStorage.getItem(QUIZ_LOCAL_BANK_KEY) || '{}');
      if (loc && typeof loc === 'object' && !Array.isArray(loc)) qz.localBank = loc;
    } catch (_) { qz.localBank = {}; }
    try {
      const cld = JSON.parse(localStorage.getItem(QUIZ_CLOUD_BANK_KEY) || '{}');
      if (cld && typeof cld === 'object' && !Array.isArray(cld)) qz.cloudBank = cld;
    } catch (_) { qz.cloudBank = {}; }
    try {
      const pend = JSON.parse(localStorage.getItem(QUIZ_PENDING_KEY) || '[]');
      if (Array.isArray(pend)) qz.pendingQueue = pend.slice(0, QUIZ_PENDING_MAX);
    } catch (_) { qz.pendingQueue = []; }
    try {
      const m = JSON.parse(localStorage.getItem(QUIZ_META_KEY) || '{}');
      if (m && typeof m === 'object') {
        qz.meta = {
          cloudUpdatedAt: String(m.cloudUpdatedAt || ''),
          lastSyncAt: Number(m.lastSyncAt) || 0,
          lastUploadAt: Number(m.lastUploadAt) || 0,
          cloudCount: Number(m.cloudCount) || Object.keys(qz.cloudBank).length
        };
      }
    } catch (_) { /* ignore */ }
  }

  function saveQuizLocalBank() {
    const bank = state.quiz.localBank || {};
    const keys = Object.keys(bank);
    if (keys.length > QUIZ_LOCAL_MAX) {
      keys.sort((a, b) => (Number(bank[a]?.t) || 0) - (Number(bank[b]?.t) || 0));
      const drop = keys.length - QUIZ_LOCAL_MAX;
      for (let i = 0; i < drop; i++) delete bank[keys[i]];
    }
    try {
      localStorage.setItem(QUIZ_LOCAL_BANK_KEY, JSON.stringify(bank));
    } catch (err) {
      addLog(`[知識王] 本機題庫儲存失敗（空間可能不足）：${err?.message || err}`);
    }
  }

  function saveQuizCloudBank() {
    const bank = state.quiz.cloudBank || {};
    const keys = Object.keys(bank);
    let toStore = bank;
    if (keys.length > QUIZ_CLOUD_MAX) {
      toStore = {};
      keys.slice(keys.length - QUIZ_CLOUD_MAX).forEach(k => { toStore[k] = bank[k]; });
    }
    try {
      localStorage.setItem(QUIZ_CLOUD_BANK_KEY, JSON.stringify(toStore));
    } catch (_) { /* ignore quota error; memory cache remains active */ }
  }

  function saveQuizPending() {
    if (state.quiz.pendingQueue.length > QUIZ_PENDING_MAX) {
      state.quiz.pendingQueue = state.quiz.pendingQueue.slice(-QUIZ_PENDING_MAX);
    }
    try {
      localStorage.setItem(QUIZ_PENDING_KEY, JSON.stringify(state.quiz.pendingQueue));
    } catch (_) { /* ignore */ }
  }

  function saveQuizMeta() {
    try {
      localStorage.setItem(QUIZ_META_KEY, JSON.stringify(state.quiz.meta));
    } catch (_) { /* ignore */ }
  }

  async function syncQuizCloudBank(opts = {}) {
    const qz = state.quiz;
    const url = getQuizRelayUrl();
    if (!url) {
      if (!opts.silent) {
        qz.error = '目前沒有可用的雲端題庫連線端點。';
        qz.statusText = '';
        safeRefreshQuizViews();
      }
      return false;
    }
    if (qz.syncing) return false;
    if (opts.silent && opts.minGapMs && (Date.now() - (qz.meta.lastSyncAt || 0) < opts.minGapMs)) {
      return false;
    }

    qz.syncing = true;
    qz.error = '';
    if (!opts.silent) {
      qz.statusText = '正在同步雲端試算表題庫…';
      safeRefreshQuizViews();
    }
    renderModuleBar();

    try {
      const sep = url.includes('?') ? '&' : '?';
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
      const res = await fetch(`${url}${sep}action=list&t=${Date.now()}`, {
        method: 'GET',
        mode: 'cors',
        redirect: 'follow',
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (tid) clearTimeout(tid);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok || typeof data.items !== 'object') {
        throw new Error(data?.error || `HTTP ${res.status}（請確認 GAS 部署存取權設為「所有人」）`);
      }

      qz.cloudBank = data.items || {};
      const cnt = Number(data.count ?? Object.keys(qz.cloudBank).length) || 0;
      qz.meta.cloudCount = cnt;
      qz.meta.cloudUpdatedAt = String(data.updatedAt || '');
      qz.meta.lastSyncAt = Date.now();
      saveQuizCloudBank();
      saveQuizMeta();

      qz.statusText = `雲端題庫已同步（共 ${cnt} 題）`;
      if (!opts.silent) {
        addLog(`[知識王] 雲端試算表題庫同步完成：共 ${cnt} 題。`);
        setStatus(`知識王雲端已同步（${cnt} 題）`);
      }
      if (qz.inQuizRound && !qz.answeredOnScreen && qz.currentKey && (!qz.currentAnswerInfo || qz.currentAnswerInfo.source === 'ai')) {
        const hit = lookupQuizAnswerLocalOrCloud(qz.currentKey, qz.currentOptions);
        if (hit) {
          qz.currentAnswerInfo = hit;
          applyQuizOptionHighlight();
        }
      }
      return true;
    } catch (err) {
      const msg = err?.message || String(err);
      qz.error = /Failed to fetch|NetworkError|Load failed/i.test(msg)
        ? `連線試算表中繼失敗（可能是 CSP 限制或 GAS 未部署為「所有人」存取）：${msg}`
        : `同步失敗：${msg}`;
      if (!opts.silent) addLog(`[知識王] ${qz.error}`);
      return false;
    } finally {
      qz.syncing = false;
      renderModuleBar();
      safeRefreshQuizViews();
      renderNav();
      updateFooterUI();
    }
  }

  async function testQuizRelayPing() {
    const qz = state.quiz;
    const url = getQuizRelayUrl();
    if (!url) {
      qz.error = '目前沒有可用的雲端題庫連線端點。';
      safeRefreshQuizViews();
      return false;
    }
    qz.testing = true;
    qz.error = '';
    qz.statusText = '正在測試中繼連線…';
    safeRefreshQuizViews();
    try {
      const sep = url.includes('?') ? '&' : '?';
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
      const res = await fetch(`${url}${sep}action=ping&t=${Date.now()}`, {
        method: 'GET',
        mode: 'cors',
        redirect: 'follow',
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (tid) clearTimeout(tid);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      const pwNote = data.passcodeRequired ? '需填寫寫入密碼' : '免密碼開放回傳';
      qz.statusText = `連線成功！試算表目前 ${data.count ?? 0} 題（${pwNote}｜${data.serverTime || ''}）`;
      addLog(`[知識王] 中繼連線測試成功：${qz.statusText}`);
      setStatus('知識王試算表中繼連線成功');
      return true;
    } catch (err) {
      const msg = err?.message || String(err);
      qz.error = `連線測試失敗：${msg}（請確認雲端服務存取權限或網路連線）`;
      addLog(`[知識王] ${qz.error}`);
      return false;
    } finally {
      qz.testing = false;
      safeRefreshQuizViews();
    }
  }

  async function uploadQuizEntriesToRelay(entries, action = 'submit', retryCount = 0) {
    const url = getQuizRelayUrl();
    if (!url) throw new Error('目前沒有可用的雲端題庫連線端點');
    const bodyStr = JSON.stringify({
      action,
      passcode: String(settings.quiz?.passcode || '').trim(),
      entries: entries.map(e => ({
        question: e.q,
        answer: e.a,
        source: e.src || 'game-dom',
        answeredAt: e.t || Date.now()
      }))
    });
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), 18000) : null;
    try {
      // 使用 text/plain 避開 CORS OPTIONS 預檢請求（Google Apps Script 網頁應用程式標準寫法）
      const res = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: bodyStr,
        signal: ctrl ? ctrl.signal : undefined
      });
      const data = await res.json().catch(() => null);
      if (data && data.retryable && retryCount < 2) {
        await sleep(500 + Math.floor(Math.random() * 1200));
        return uploadQuizEntriesToRelay(entries, action, retryCount + 1);
      }
      if (!res.ok || !data || !data.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function uploadQuizPending(opts = {}) {
    const qz = state.quiz;
    if (qz.uploading) return false;
    const url = getQuizRelayUrl();
    if (!url) {
      if (!opts.silent) {
        qz.error = '目前沒有可用的雲端連線，新題已安全保留在本機待上傳佇列。';
        safeRefreshQuizViews();
      }
      return false;
    }
    if (!qz.pendingQueue.length) {
      if (!opts.silent) {
        qz.statusText = '目前沒有待上傳的新題。';
        safeRefreshQuizViews();
      }
      return true;
    }

    qz.uploading = true;
    qz.error = '';
    if (!opts.silent) {
      qz.statusText = `正在上傳 ${qz.pendingQueue.length} 題至 Google 試算表…`;
      safeRefreshQuizViews();
    }
    renderModuleBar();

    try {
      const batch = qz.pendingQueue.slice(0, 15);
      const data = await uploadQuizEntriesToRelay(batch, 'submit');
      const sentKeys = new Set(batch.map(x => x.key));
      batch.forEach(item => {
        if (!qz.cloudBank[item.key]) qz.cloudBank[item.key] = item.a;
      });
      qz.pendingQueue = qz.pendingQueue.filter(x => !sentKeys.has(x.key));
      qz.meta.lastUploadAt = Date.now();
      qz.meta.cloudCount = Number(data.totalCount ?? Object.keys(qz.cloudBank).length) || 0;
      qz.meta.cloudUpdatedAt = String(data.updatedAt || qz.meta.cloudUpdatedAt);
      saveQuizPending();
      saveQuizCloudBank();
      saveQuizMeta();

      const msg = `已同步試算表：新增 ${data.added || 0} 題、確認 ${data.confirmed || 0} 題${data.conflicts ? `、異議 ${data.conflicts} 題(保留原答案)` : ''}（雲端共 ${qz.meta.cloudCount} 題）`;
      qz.lastUploadResult = msg;
      qz.statusText = msg;
      addLog(`[知識王] ${msg}`);
      if (!opts.silent) setStatus(msg);

      if (qz.pendingQueue.length > 0) {
        setTimeout(() => uploadQuizPending({ silent: true, auto: true }), 900);
      }
      return true;
    } catch (err) {
      const msg = err?.message || String(err);
      qz.error = `上傳失敗（已保留在本機，稍後可重試）：${msg}`;
      addLog(`[知識王] ${qz.error}`);
      return false;
    } finally {
      qz.uploading = false;
      renderModuleBar();
      safeRefreshQuizViews();
      renderNav();
      updateFooterUI();
    }
  }

  async function uploadAllLocalQuizToCloud() {
    const qz = state.quiz;
    if (qz.uploading) return;
    const url = getQuizRelayUrl();
    if (!url) {
      window.alert('目前沒有可用的雲端題庫連線端點。');
      return;
    }
    const keys = Object.keys(qz.localBank || {});
    if (!keys.length) {
      window.alert('目前本機題庫是空的，沒有題目可匯入雲端。');
      return;
    }
    if (!window.confirm(`確定將本機 ${keys.length} 題批次匯入雲端 Google 試算表嗎？（重複題會自動去重並增加確認次數，不會覆蓋既有正解）`)) return;

    qz.uploading = true;
    qz.error = '';
    renderModuleBar();
    safeRefreshQuizViews();

    let totalAdded = 0;
    let totalConfirmed = 0;
    let totalConflicts = 0;
    try {
      const allEntries = keys.map(k => ({
        key: k,
        q: qz.localBank[k]?.q || '',
        a: qz.localBank[k]?.a || '',
        t: qz.localBank[k]?.t || Date.now(),
        src: 'batch-import'
      })).filter(x => x.q && x.a);

      const chunkSize = 150;
      for (let i = 0; i < allEntries.length; i += chunkSize) {
        const chunk = allEntries.slice(i, i + chunkSize);
        qz.statusText = `正在匯入第 ${i + 1}～${Math.min(i + chunk.length, allEntries.length)} / ${allEntries.length} 題…`;
        safeRefreshQuizViews();
        const data = await uploadQuizEntriesToRelay(chunk, 'import');
        totalAdded += Number(data.added || 0);
        totalConfirmed += Number(data.confirmed || 0);
        totalConflicts += Number(data.conflicts || 0);
        chunk.forEach(item => {
          if (!qz.cloudBank[item.key]) qz.cloudBank[item.key] = item.a;
        });
        qz.meta.cloudCount = Number(data.totalCount ?? Object.keys(qz.cloudBank).length) || 0;
        if (i + chunkSize < allEntries.length) await sleep(600);
      }

      qz.pendingQueue = [];
      qz.meta.lastUploadAt = Date.now();
      saveQuizPending();
      saveQuizCloudBank();
      saveQuizMeta();
      const summary = `批次匯入完成：新增 ${totalAdded} 題、確認 ${totalConfirmed} 題${totalConflicts ? `、異議 ${totalConflicts} 題` : ''}（雲端共 ${qz.meta.cloudCount} 題）。`;
      qz.statusText = summary;
      qz.lastUploadResult = summary;
      addLog(`[知識王] ${summary}`);
      setStatus(summary);
    } catch (err) {
      qz.error = `批次匯入失敗：${err?.message || err}`;
      addLog(`[知識王] ${qz.error}`);
    } finally {
      qz.uploading = false;
      renderModuleBar();
      safeRefreshQuizViews();
      renderNav();
      updateFooterUI();
    }
  }

  function exportQuizBankJson() {
    const qz = state.quiz;
    const payload = {
      exportedAt: new Date().toISOString(),
      version: VERSION,
      localBank: qz.localBank,
      pendingQueue: qz.pendingQueue,
      cloudCount: Object.keys(qz.cloudBank).length
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `szg-quiz-bank-v${VERSION}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    addLog(`[知識王] 已匯出本機題庫備份（${Object.keys(qz.localBank).length} 題）。`);
    setStatus('知識王題庫 JSON 已下載');
  }

  function importQuizBankJsonText(rawText) {
    const qz = state.quiz;
    try {
      const parsed = JSON.parse(rawText);
      let imported = 0;
      const addOne = (q, a, t) => {
        const cleanQ = norm(q);
        const cleanA = norm(a);
        const k = normQuizKey(cleanQ);
        if (!k || !cleanQ || !cleanA) return;
        if (!qz.localBank[k]) imported++;
        qz.localBank[k] = { q: cleanQ, a: cleanA, t: Number(t) || Date.now() };
      };
      if (parsed && typeof parsed.localBank === 'object' && !Array.isArray(parsed.localBank)) {
        Object.keys(parsed.localBank).forEach(k => {
          const v = parsed.localBank[k];
          if (v && typeof v === 'object') addOne(v.q || k, v.a, v.t);
          else if (typeof v === 'string') addOne(k, v);
        });
      } else if (Array.isArray(parsed)) {
        parsed.forEach(item => {
          if (item && typeof item === 'object') addOne(item.q || item.question, item.a || item.answer, item.t || item.answeredAt);
        });
      } else if (parsed && typeof parsed === 'object') {
        Object.keys(parsed).forEach(k => {
          const v = parsed[k];
          if (typeof v === 'string') addOne(k, v);
          else if (v && typeof v === 'object' && (v.a || v.answer)) addOne(v.q || v.question || k, v.a || v.answer, v.t);
        });
      }
      saveQuizLocalBank();
      const msg = `匯入完成：新增 ${imported} 題（本機目前共 ${Object.keys(qz.localBank).length} 題）。`;
      qz.statusText = msg;
      addLog(`[知識王] ${msg}`);
      safeRefreshQuizViews();
      renderNav();
    } catch (err) {
      qz.error = `匯入 JSON 失敗：${err?.message || err}`;
      safeRefreshQuizViews();
    }
  }

  function spacedTextExcludeQuizBadge(el) {
    if (!el) return '';
    try {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode: node => {
          const p = node.parentElement;
          if (p && p.closest && p.closest('[data-szg-quiz-badge]')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      const parts = [];
      let n;
      while ((n = walker.nextNode())) {
        const t = String(n.nodeValue || '').trim();
        if (t) parts.push(t);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    } catch (_) {
      return norm(el.textContent || '');
    }
  }

  function parseKnowledgeOptionEl(btn) {
    const idx = Number(btn.getAttribute('data-knowledge-option'));
    const rawText = spacedTextExcludeQuizBadge(btn);
    const isCorrectMark = /[✓✔]\s*正確答案/.test(rawText) || /正確答案/.test(rawText);
    const isWrongMark = /[✗×✕]\s*回答錯誤/.test(rawText) || /回答錯誤/.test(rawText);
    let cleaned = rawText
      .replace(/[✓✔✗×✕]?\s*(?:正確答案|回答錯誤).*$/, '')
      .trim();
    let label = ['A', 'B', 'C', 'D'][idx] || String(idx + 1);
    const mLead = cleaned.match(/^([A-Da-d])(?:\s+|[.、．:：]+\s*)(.+)$/);
    if (mLead) {
      label = mLead[1].toUpperCase();
      cleaned = norm(mLead[2]);
    }
    return { idx, label, text: cleaned, rawText, isCorrectMark, isWrongMark, el: btn };
  }

  function readKnowledgeDomState() {
    const optBtns = Array.from(document.querySelectorAll('button[data-knowledge-option], [role="button"][data-knowledge-option]'))
      .filter(el => !inPanel(el) && isVisible(el));
    const tabBtn = document.querySelector('button[data-leisure-tab="knowledge"]');
    const tabActive = !!(tabBtn && isVisible(tabBtn) && (
      tabBtn.getAttribute('aria-selected') === 'true' ||
      tabBtn.getAttribute('aria-pressed') === 'true' ||
      /active|selected|on/i.test(String(tabBtn.className || ''))
    ));
    const hasKnowledgeHeading = Array.from(document.querySelectorAll('h1, h2, h3, h4, [role="heading"]'))
      .some(el => !inPanel(el) && isVisible(el) && norm(el.textContent) === '知識王');
    const onKnowledgePage = optBtns.length > 0 || tabActive || (hasKnowledgeHeading && !!(document.getElementById('knowledgeSkip') || findButton('開始作答')));

    if (!onKnowledgePage) {
      return { onKnowledgePage: false, inQuizRound: false, question: '', options: [], progress: '', answered: false };
    }

    if (!optBtns.length) {
      return { onKnowledgePage: true, inQuizRound: false, question: '', options: [], progress: '', answered: false };
    }

    optBtns.sort((a, b) => (Number(a.getAttribute('data-knowledge-option')) || 0) - (Number(b.getAttribute('data-knowledge-option')) || 0));
    const options = optBtns.map(parseKnowledgeOptionEl);
    const firstRect = optBtns[0].getBoundingClientRect();

    let question = '';
    let bestGap = Infinity;
    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, [role="heading"]'))
      .filter(el => !inPanel(el) && isVisible(el));
    for (const h of headings) {
      const txt = spacedTextExcludeQuizBadge(h);
      if (!txt || txt === '知識王' || txt === '休閒娛樂' || /^本輪答對/.test(txt) || /^今日剩餘/.test(txt)) continue;
      if (/^第\s*\d+\s*[/／]\s*\d+\s*題$/.test(txt)) continue;
      const r = h.getBoundingClientRect();
      const gap = firstRect.top - r.bottom;
      if (gap >= -12 && gap < bestGap) {
        bestGap = gap;
        question = txt;
      }
    }
    if (!question) {
      const fallback = Array.from(document.querySelectorAll('p, div'))
        .filter(el => !inPanel(el) && isVisible(el) && (!el.children || el.children.length <= 2));
      for (const el of fallback) {
        const txt = spacedTextExcludeQuizBadge(el);
        if (!txt || txt.length < 6 || txt.length > 220) continue;
        if (/^(知識王|休閒娛樂|不限時|已作答|跳過此題|開始作答)/.test(txt)) continue;
        if (/^今日剩餘|^第\s*\d+\s*[/／]\s*\d+\s*題/.test(txt)) continue;
        const r = el.getBoundingClientRect();
        const gap = firstRect.top - r.bottom;
        if (gap >= 0 && gap < 160 && gap < bestGap && (/[？?]/.test(txt) || txt.length >= 12)) {
          bestGap = gap;
          question = txt;
        }
      }
    }

    let progress = '';
    let hasAnsweredBadge = false;
    const shortNodes = Array.from(document.querySelectorAll('span, div, p'))
      .filter(el => !inPanel(el) && isVisible(el) && (!el.children || el.children.length <= 1));
    for (const el of shortNodes) {
      const t = spacedTextExcludeQuizBadge(el);
      if (!progress) {
        const m = t.match(/^第\s*(\d+\s*[/／]\s*\d+)\s*題$/);
        if (m) progress = m[1].replace(/\s+/g, '');
      }
      if (t === '已作答') hasAnsweredBadge = true;
    }

    const answered = hasAnsweredBadge || options.some(o => o.isCorrectMark || o.isWrongMark);
    return { onKnowledgePage: true, inQuizRound: true, question, options, progress, answered };
  }

  function matchOptionIdxByAnswer(options, answerText) {
    if (!Array.isArray(options) || !options.length || !answerText) return null;
    const targetExact = normQuizKey(answerText);
    const targetBare = stripQuizBrackets(answerText);
    if (!targetExact) return null;

    const exactHit = options.find(o => normQuizKey(o.text) === targetExact);
    if (exactHit) return exactHit.idx;

    if (targetBare) {
      const bareHit = options.find(o => stripQuizBrackets(o.text) === targetBare);
      if (bareHit) return bareHit.idx;
    }

    if (targetBare.length >= 2) {
      const subHits = options.filter(o => {
        const ob = stripQuizBrackets(o.text);
        return ob.length >= 2 && (ob.includes(targetBare) || targetBare.includes(ob));
      });
      if (subHits.length === 1) return subHits[0].idx;
    }
    return null;
  }

  function clearQuizOptionHighlights() {
    document.querySelectorAll('.szg-quiz-rec-bank, .szg-quiz-rec-ai').forEach(el => {
      el.classList.remove('szg-quiz-rec-bank', 'szg-quiz-rec-ai');
    });
    document.querySelectorAll('[data-szg-quiz-badge]').forEach(el => el.remove());
  }

  function applyQuizOptionHighlight() {
    clearQuizOptionHighlights();
    const qz = state.quiz;
    if (!settings.quiz?.highlightOnGame) return;
    if (!qz.inQuizRound || qz.answeredOnScreen) return;
    const info = qz.currentAnswerInfo;
    if (!info || info.optionIdx == null) return;

    const btn = document.querySelector(`button[data-knowledge-option="${info.optionIdx}"], [role="button"][data-knowledge-option="${info.optionIdx}"]`);
    if (!btn || !isVisible(btn)) return;

    ensureQuizHighlightStyle();
    const isBank = info.source === 'local' || info.source === 'cloud';
    btn.classList.add(isBank ? 'szg-quiz-rec-bank' : 'szg-quiz-rec-ai');

    const badge = document.createElement('span');
    badge.setAttribute('data-szg-quiz-badge', '1');
    badge.className = `szg-quiz-badge ${isBank ? 'bank' : 'ai'}`;
    badge.textContent = info.source === 'local'
      ? '本機題庫'
      : info.source === 'cloud'
        ? '雲端題庫'
        : `AI 推薦${info.confidence ? `・${info.confidence}` : ''}`;
    btn.appendChild(badge);
  }

  function lookupQuizAnswerLocalOrCloud(key, options) {
    const qz = state.quiz;
    if (!key) return null;
    const loc = qz.localBank[key];
    if (loc && loc.a) {
      const idx = matchOptionIdxByAnswer(options, loc.a);
      if (idx != null) {
        return {
          source: 'local',
          optionIdx: idx,
          answerText: loc.a,
          reason: '命中本機已驗證題庫（零 API 消耗）',
          confidence: '極高',
          sources: []
        };
      }
    }
    const cldAns = qz.cloudBank[key];
    if (typeof cldAns === 'string' && cldAns.trim()) {
      const idx = matchOptionIdxByAnswer(options, cldAns);
      if (idx != null) {
        return {
          source: 'cloud',
          optionIdx: idx,
          answerText: cldAns.trim(),
          reason: '命中 Google 試算表共用題庫（零 API 消耗）',
          confidence: '極高',
          sources: []
        };
      }
    }
    return null;
  }

  function buildQuizGoogleQuery() {
    const qz = state.quiz;
    if (!qz.currentQuestion) return '';
    const optStr = (qz.currentOptions || []).map(o => `${o.label} ${o.text}`).join(' ');
    return `${qz.currentQuestion} ${optStr}`.trim();
  }

  function openGoogleSearchForQuiz() {
    const query = buildQuizGoogleQuery();
    if (!query) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(query).catch(() => {});
    }
    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (_) {
      window.alert(`已複製題目（若未能自動開新分頁請手動貼到 Google）：\n\n${query}`);
    }
  }

  async function runQuizAiSearch(opts = {}) {
    const qz = state.quiz;
    if (qz.aiLoading) return false;
    if (!qz.inQuizRound || !qz.currentQuestion || !qz.currentOptions.length) {
      if (!opts.silent) {
        qz.aiError = '目前畫面上沒有進行中的知識王題目。';
        safeRefreshQuizViews();
      }
      return false;
    }

    const key = (settings.ex.geminiApiKey || '').trim();
    if (!key) {
      qz.aiError = '尚未填入 Gemini API Key，可於「題庫」分頁下方填入，或直接點「開 Google 搜尋」。';
      safeRefreshQuizViews();
      return false;
    }

    const qKeySnapshot = qz.currentKey;
    const model = EX_LEGACY_MODEL_MAP[settings.ex.geminiModel] || settings.ex.geminiModel || 'gemini-4-hydrogen';
    const optLines = qz.currentOptions.map(o => `${o.label}. ${o.text}`).join('\n');
    const prompt = [
      '你是一位知識競賽查證助手。請務必先使用 Google 搜尋查證事實，逐一比對下列 4 個選項後再選出正確答案，切勿憑模糊記憶亂猜。',
      '請嚴格依照下列 3 行繁體中文格式回覆，不要加上多餘前言：',
      '推薦：<選項代號 A/B/C/D> <選項完整文字>',
      '把握：<高 或 中 或 低>',
      '理由：<一句精簡白話的查證依據，40字以內>',
      '',
      `題目：${qz.currentQuestion}`,
      '選項：',
      optLines
    ].join('\n');

    qz.aiLoading = true;
    qz.aiError = '';
    qz.lastQueriedKey = qKeySnapshot;
    renderModuleBar();
    safeRefreshQuizViews();
    updateFooterUI();

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 1.0, maxOutputTokens: 450 },
        tools: [{ google_search: {} }]
      };
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 16000) : null;
      const res = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl ? ctrl.signal : undefined
      });
      if (tid) clearTimeout(tid);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error?.message || `HTTP ${res.status}`);
      }

      if (state.quiz.currentKey !== qKeySnapshot) return false;

      const cand = data?.candidates?.[0];
      const text = (cand?.content?.parts || []).map(p => p.text || '').join('').trim();
      if (!text) throw new Error('模型回傳空白内容');

      const chunks = cand?.groundingMetadata?.groundingChunks || [];
      const sources = [];
      const seenUris = new Set();
      chunks.forEach(ch => {
        const web = ch?.web;
        if (web?.uri && !seenUris.has(web.uri)) {
          seenUris.add(web.uri);
          sources.push({ title: web.title || web.uri, uri: web.uri });
        }
      });

      const mRec = text.match(/推薦\s*[:：]\s*([^\n]+)/);
      const mConf = text.match(/把握\s*[:：]\s*(高|中|低)/);
      const mReason = text.match(/理由\s*[:：]\s*([^\n]+)/);
      const recLine = mRec ? norm(mRec[1]) : text.split('\n')[0];

      let matchedIdx = null;
      const mLetter = recLine.match(/^([A-Da-d])(?:[\s\.、．:：]|$)/);
      if (mLetter) {
        const wantLabel = mLetter[1].toUpperCase();
        const found = qz.currentOptions.find(o => o.label === wantLabel);
        if (found) matchedIdx = found.idx;
      }
      if (matchedIdx == null) {
        const strippedRec = recLine.replace(/^[A-Da-d][\s\.、．:：]+/, '').trim();
        matchedIdx = matchOptionIdxByAnswer(qz.currentOptions, strippedRec);
      }
      if (matchedIdx == null) {
        matchedIdx = matchOptionIdxByAnswer(qz.currentOptions, text);
      }

      const chosenOpt = matchedIdx != null ? qz.currentOptions.find(o => o.idx === matchedIdx) : null;
      qz.currentAnswerInfo = {
        source: 'ai',
        optionIdx: matchedIdx,
        answerText: chosenOpt ? chosenOpt.text : recLine,
        confidence: mConf ? mConf[1] : '',
        reason: mReason ? norm(mReason[1]) : text.slice(0, 80),
        sources: sources.slice(0, 4),
        modelUsed: model
      };
      applyQuizOptionHighlight();
      addLog(`[知識王] AI 聯網解答：${chosenOpt ? `${chosenOpt.label} ${chosenOpt.text}` : recLine}${mConf ? `（把握：${mConf[1]}）` : ''}`);
      return true;
    } catch (err) {
      if (state.quiz.currentKey !== qKeySnapshot) return false;
      const msg = err?.message || String(err);
      qz.aiError = `AI 聯網搜尋失敗：${msg}（已停用純記憶猜測，請點右側「開 Google 搜尋」）`;
      addLog(`[知識王] ${qz.aiError}`);
      return false;
    } finally {
      qz.aiLoading = false;
      renderModuleBar();
      safeRefreshQuizViews();
      updateFooterUI();
    }
  }

  async function enterKnowledgePage() {
    const qz = state.quiz;
    if (qz.entering) return false;
    qz.entering = true;
    try {
      let tabBtn = document.querySelector('button[data-leisure-tab="knowledge"]');
      if (tabBtn && isVisible(tabBtn)) {
        tabBtn.click();
        await sleep(300);
        processKnowledgeDomTick();
        return true;
      }
      const leisureBtn = findClickableByText(t => t === '休閒娛樂' || (t.includes('休閒娛樂') && t.length <= 8));
      if (!leisureBtn) throw new Error('找不到「休閒娛樂」按鈕');
      leisureBtn.click();
      tabBtn = await waitFor(() => {
        const b = document.querySelector('button[data-leisure-tab="knowledge"]');
        return (b && isVisible(b)) ? b : null;
      }, 5000);
      if (!tabBtn) throw new Error('進入休閒娛樂後找不到「知識王」分頁');
      tabBtn.click();
      await sleep(350);
      processKnowledgeDomTick();
      return true;
    } catch (err) {
      qz.error = `進入知識王失敗：${err?.message || err}`;
      addLog(`[知識王] ${qz.error}`);
      safeRefreshQuizViews();
      return false;
    } finally {
      qz.entering = false;
    }
  }

  function scheduleQuizAutoUpload(delayMs = 700) {
    const qz = state.quiz;
    if (!settings.quiz?.autoUploadAfterRound || !getQuizRelayUrl()) return;
    if (!qz.pendingQueue.length) return;
    if (qz.autoUploadTimer) clearTimeout(qz.autoUploadTimer);
    qz.autoUploadTimer = setTimeout(() => {
      qz.autoUploadTimer = null;
      uploadQuizPending({ silent: true, auto: true });
    }, delayMs);
  }

  function processKnowledgeDomTick() {
    const qz = state.quiz;
    const snap = readKnowledgeDomState();
    const prevOnPage = qz.onKnowledgePage;
    const prevInRound = qz.inQuizRound;
    const prevKey = qz.currentKey;
    const prevAnswered = qz.answeredOnScreen;

    qz.onKnowledgePage = snap.onKnowledgePage;
    qz.inQuizRound = snap.inQuizRound;
    qz.roundProgress = snap.progress;
    qz.answeredOnScreen = snap.answered;

    if (snap.onKnowledgePage && !prevOnPage) {
      if (settings.quiz?.autoSyncOnEnter && getQuizRelayUrl()) {
        syncQuizCloudBank({ silent: true, minGapMs: 60000 });
      }
    }

    if (!snap.inQuizRound) {
      clearQuizOptionHighlights();
      if (qz.roundWasActive && snap.onKnowledgePage && qz.pendingQueue.length > 0) {
        qz.roundWasActive = false;
        scheduleQuizAutoUpload(700);
      } else if (!snap.onKnowledgePage) {
        qz.roundWasActive = false;
      }
      if (prevInRound) {
        qz.currentKey = '';
        qz.currentQuestion = '';
        qz.currentOptions = [];
        qz.currentAnswerInfo = null;
        qz.aiError = '';
        safeRefreshQuizViews();
        updateFooterUI();
      }
      return;
    }

    qz.roundWasActive = true;
    const qKey = normQuizKey(snap.question);
    qz.currentQuestion = snap.question;
    qz.currentOptions = snap.options;
    qz.currentKey = qKey;

    if (snap.answered && qKey && snap.question) {
      clearQuizOptionHighlights();
      const correctOpt = snap.options.find(o => o.isCorrectMark);
      if (correctOpt && correctOpt.text && !qz.capturedKeysThisSession[qKey]) {
        qz.capturedKeysThisSession[qKey] = correctOpt.text;
        const now = Date.now();
        qz.localBank[qKey] = { q: snap.question, a: correctOpt.text, t: now };
        saveQuizLocalBank();

        const cloudSame = qz.cloudBank[qKey] && normQuizKey(qz.cloudBank[qKey]) === normQuizKey(correctOpt.text);
        if (!cloudSame && !qz.pendingQueue.some(x => x.key === qKey && normQuizKey(x.a) === normQuizKey(correctOpt.text))) {
          qz.pendingQueue.push({
            key: qKey,
            q: snap.question,
            a: correctOpt.text,
            t: now,
            src: 'game-dom'
          });
          saveQuizPending();
          addLog(`[知識王] 已自動收錄正解：「${correctOpt.text}」（待上傳 ${qz.pendingQueue.length} 題）`);
          if (qz.pendingQueue.length >= 5) {
            scheduleQuizAutoUpload(1200);
          }
        } else {
          addLog(`[知識王] 正解「${correctOpt.text}」已存在雲端題庫，略過重複上傳。`);
        }
        renderNav();
      }
      if (!prevAnswered || prevKey !== qKey) {
        safeRefreshQuizViews();
        updateFooterUI();
      }
      return;
    }

    if (qKey && (qKey !== prevKey || prevAnswered)) {
      qz.currentAnswerInfo = null;
      qz.aiError = '';
      const bankHit = lookupQuizAnswerLocalOrCloud(qKey, snap.options);
      if (bankHit) {
        qz.currentAnswerInfo = bankHit;
        addLog(`[知識王] 命中${bankHit.source === 'local' ? '本機' : '雲端'}題庫 → ${snap.options.find(o => o.idx === bankHit.optionIdx)?.label || ''} ${bankHit.answerText}`);
      } else if (settings.quiz?.autoAiOnMiss && (settings.ex.geminiApiKey || '').trim() && qz.lastQueriedKey !== qKey) {
        runQuizAiSearch({ silent: true });
      }
      applyQuizOptionHighlight();
      safeRefreshQuizViews();
      updateFooterUI();
    }
  }

  function startQuizWatcher() {
    const qz = state.quiz;
    if (qz.observer || !document.body) return;

    const scheduleTick = () => {
      if (qz.debounceTimer) clearTimeout(qz.debounceTimer);
      qz.debounceTimer = setTimeout(() => {
        qz.debounceTimer = null;
        try { processKnowledgeDomTick(); } catch (_) { /* ignore */ }
      }, 120);
    };

    try {
      qz.observer = new MutationObserver(muts => {
        for (const m of muts) {
          const t = m.target;
          if (!t) continue;
          if (t.closest && (t.closest(`#${ROOT_ID}`) || t.closest('[data-szg-quiz-badge]'))) continue;
          if (m.addedNodes?.length === 1 && m.addedNodes[0]?.hasAttribute?.('data-szg-quiz-badge')) continue;
          if (m.removedNodes?.length === 1 && m.removedNodes[0]?.hasAttribute?.('data-szg-quiz-badge')) continue;
          scheduleTick();
          break;
        }
      });
      qz.observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    } catch (_) { /* ignore */ }

    if (!qz.pollTimer) {
      qz.pollTimer = setInterval(() => {
        try {
          if (document.querySelector('button[data-knowledge-option], button[data-leisure-tab="knowledge"]') || qz.inQuizRound || qz.onKnowledgePage) {
            processKnowledgeDomTick();
          }
        } catch (_) { /* ignore */ }
      }, 650);
    }
    try { processKnowledgeDomTick(); } catch (_) { /* ignore */ }
  }

  function safeRefreshQuizViews() {
    const act = document.activeElement;
    const isTypingInQuiz = !!(act && inPanel(act) && /^(INPUT|SELECT|TEXTAREA)$/.test(act.tagName) && act.closest('[data-view="quiz_bank"]'));
    renderQuizLive();
    if (!isTypingInQuiz) renderQuizBank();
  }

  function renderQuizLive() {
    const el = dom.views?.quiz_live;
    if (!el) return;
    const qz = state.quiz;
    const cfg = settings.quiz;
    const hasRelay = !!getQuizRelayUrl();
    const isCustomRelay = hasQuizCustomRelay();
    const hasKey = !!(settings.ex.geminiApiKey || '').trim();
    const localCount = Object.keys(qz.localBank || {}).length;
    const cloudCount = Object.keys(qz.cloudBank || {}).length;
    const pendCount = (qz.pendingQueue || []).length;
    const info = qz.currentAnswerInfo;
    const lastSyncStr = qz.meta.lastSyncAt
      ? new Date(qz.meta.lastSyncAt).toLocaleTimeString('zh-TW', { hour12: false })
      : '尚未同步';

    el.innerHTML = `
      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <div style="display:flex;align-items:center;gap:6px">
            <strong>知識王雲端題庫</strong>
            <span class="hub-tag ${hasRelay ? 'exact' : 'near'}">${hasRelay ? (isCustomRelay ? '自訂雲端' : '雲端已內建') : '未連線'}</span>
          </div>
          <div style="display:flex;gap:5px">
            <button type="button" class="hub-btn-sm" data-qz-act="sync" ${qz.syncing || !hasRelay ? 'disabled' : ''}>${qz.syncing ? '同步中…' : '刷新雲端'}</button>
            ${pendCount ? `<button type="button" class="hub-btn-sm active" data-qz-act="upload" ${qz.uploading || !hasRelay ? 'disabled' : ''}>${qz.uploading ? '上傳中…' : `上傳(${pendCount})`}</button>` : ''}
          </div>
        </div>
        <div class="hub-kpi-grid" style="margin-bottom:6px">
          <div class="hub-kpi accent"><strong>${cloudCount}</strong><span>雲端試算表</span></div>
          <div class="hub-kpi"><strong>${localCount}</strong><span>本機已記</span></div>
          <div class="hub-kpi"><strong>${pendCount}</strong><span>待上傳</span></div>
        </div>
        <div style="font-size:10.5px;color:var(--muted);line-height:1.5">
          上次同步：${escapeHtml(lastSyncStr)}${hasRelay ? '' : '｜雲端連線尚未就緒，可到「題庫」分頁確認設定。'}
          ${qz.statusText ? `<br><span style="color:var(--accent)">${escapeHtml(qz.statusText)}</span>` : ''}
          ${qz.error ? `<br><span style="color:var(--danger)">${escapeHtml(qz.error)}</span>` : ''}
        </div>
      </div>

      ${!qz.onKnowledgePage ? `
        <div class="hub-card" style="text-align:center;padding:18px 14px">
          <div style="font-weight:800;margin-bottom:6px">目前不在知識王畫面</div>
          <div style="font-size:11.5px;color:var(--muted);margin-bottom:10px">進入知識王後會自動同步雲端題庫、比對題目並在選項上高亮推薦答案。</div>
          <button type="button" class="hub-btn-sm active" style="padding:7px 14px" data-qz-act="enter">前往休閒娛樂 → 知識王</button>
        </div>
      ` : !qz.inQuizRound ? `
        <div class="hub-card" style="text-align:center;padding:18px 14px">
          <div style="font-weight:800;margin-bottom:6px">已在知識王大廳／結算頁</div>
          <div style="font-size:11.5px;color:var(--muted);line-height:1.55">
            按下遊戲裡的「開始作答」後，小幫手會自動比對題庫（或用 AI 聯網查證）並框出推薦選項。<br>
            每答完一題會自動抓取「✓ 正確答案」，五題結束自動上傳試算表。
          </div>
        </div>
      ` : `
        <div class="hub-card" style="border-color:${info ? (info.source === 'ai' ? 'var(--warn)' : 'var(--success)') : 'var(--border)'}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
            <span class="hub-section-title">${qz.roundProgress ? `第 ${escapeHtml(qz.roundProgress)} 題` : '目前題目'}</span>
            ${qz.answeredOnScreen
              ? '<span class="hub-tag exact">已作答・已偵測正解</span>'
              : info
                ? `<span class="hub-tag ${info.source === 'ai' ? 'near' : 'exact'}">${info.source === 'local' ? '命中本機題庫' : info.source === 'cloud' ? '命中雲端題庫' : `AI 聯網搜尋${info.confidence ? `・把握${info.confidence}` : ''}`}</span>`
                : qz.aiLoading
                  ? '<span class="hub-tag float">AI 搜尋中…</span>'
                  : '<span class="hub-tag">題庫未收錄</span>'
            }
          </div>

          <div style="font-size:13px;font-weight:800;line-height:1.55;margin-bottom:8px">${escapeHtml(qz.currentQuestion || '（讀取題目中…）')}</div>

          <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:8px">
            ${(qz.currentOptions || []).map(o => {
              const isRec = !qz.answeredOnScreen && info && info.optionIdx === o.idx;
              const isCor = qz.answeredOnScreen && o.isCorrectMark;
              const isWrg = qz.answeredOnScreen && o.isWrongMark;
              const borderCol = isCor ? 'var(--success)' : isWrg ? 'var(--danger)' : isRec ? (info.source === 'ai' ? 'var(--warn)' : 'var(--success)') : 'var(--border)';
              const bgCol = (isCor || (isRec && info.source !== 'ai')) ? 'var(--success-soft)' : isWrg ? 'var(--danger-soft)' : isRec ? 'var(--warn-soft)' : 'var(--surface-2)';
              return `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 9px;border-radius:9px;border:1px solid ${borderCol};background:${bgCol};font-size:12px">
                  <span><strong>${escapeHtml(o.label)}.</strong> ${escapeHtml(o.text)}</span>
                  ${isCor ? '<span class="hub-tag exact">正解</span>' : isWrg ? '<span class="hub-tag none">答錯</span>' : isRec ? `<span class="hub-tag ${info.source === 'ai' ? 'near' : 'exact'}">推薦</span>` : ''}
                </div>
              `;
            }).join('')}
          </div>

          ${info && !qz.answeredOnScreen ? `
            <div style="font-size:11.5px;line-height:1.55;background:var(--surface-2);border-radius:9px;padding:7px 9px;margin-bottom:8px">
              <strong>推薦：</strong>${escapeHtml(info.answerText)}<br>
              <span style="color:var(--muted)">依據：${escapeHtml(info.reason || '')}</span>
              ${(info.sources && info.sources.length) ? `
                <div style="margin-top:4px;font-size:10.5px;display:flex;gap:6px;flex-wrap:wrap">
                  ${info.sources.map(s => `<a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);text-decoration:underline">${escapeHtml(s.title.slice(0, 18))}</a>`).join('')}
                </div>
              ` : ''}
            </div>
          ` : ''}

          ${qz.aiError ? `<div style="font-size:11px;color:var(--danger);line-height:1.5;margin-bottom:8px">${escapeHtml(qz.aiError)}</div>` : ''}

          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="hub-btn-sm active" data-qz-act="ai" ${qz.aiLoading || qz.answeredOnScreen || !hasKey ? 'disabled' : ''}>${qz.aiLoading ? '搜尋中…' : (hasKey ? 'AI 聯網搜尋' : 'AI（需先填金鑰）')}</button>
            <button type="button" class="hub-btn-sm" data-qz-act="google">開 Google 搜尋</button>
            <button type="button" class="hub-btn-sm" data-qz-act="rescan">重掃題目</button>
          </div>
          <div style="font-size:10.5px;color:var(--muted);margin-top:6px">
            安全設計：小幫手僅高亮推薦選項，預設不代點作答。${cfg.highlightOnGame ? '（遊戲畫面高亮：開）' : '（遊戲畫面高亮：關）'}
          </div>
        </div>
      `}
    `;

    el.querySelector('[data-qz-act="sync"]')?.addEventListener('click', () => syncQuizCloudBank({ silent: false }));
    el.querySelector('[data-qz-act="upload"]')?.addEventListener('click', () => uploadQuizPending({ silent: false }));
    el.querySelector('[data-qz-act="enter"]')?.addEventListener('click', () => enterKnowledgePage());
    el.querySelector('[data-qz-act="ai"]')?.addEventListener('click', () => runQuizAiSearch({ silent: false }));
    el.querySelector('[data-qz-act="google"]')?.addEventListener('click', () => openGoogleSearchForQuiz());
    el.querySelector('[data-qz-act="rescan"]')?.addEventListener('click', () => {
      qz.lastQueriedKey = '';
      processKnowledgeDomTick();
      safeRefreshQuizViews();
    });
  }

  function renderQuizBank() {
    const el = dom.views?.quiz_bank;
    if (!el) return;
    const qz = state.quiz;
    const cfg = settings.quiz;
    const hasKey = !!(settings.ex.geminiApiKey || '').trim();
    const localKeys = Object.keys(qz.localBank || {});
    const cloudKeys = Object.keys(qz.cloudBank || {});
    const pendingList = qz.pendingQueue || [];

    const allRows = [];
    const seen = new Set();
    if (qz.bankSourceFilter === 'all' || qz.bankSourceFilter === 'pending') {
      pendingList.forEach(item => {
        if (seen.has(item.key)) return;
        seen.add(item.key);
        allRows.push({ q: item.q, a: item.a, tag: '待上傳', cls: 'near' });
      });
    }
    if (qz.bankSourceFilter === 'all' || qz.bankSourceFilter === 'local') {
      localKeys.forEach(k => {
        if (seen.has(k)) return;
        seen.add(k);
        const v = qz.localBank[k];
        if (v && v.a) allRows.push({ q: v.q || k, a: v.a, tag: '本機', cls: 'exact' });
      });
    }
    if (qz.bankSourceFilter === 'all' || qz.bankSourceFilter === 'cloud') {
      cloudKeys.forEach(k => {
        if (seen.has(k)) return;
        seen.add(k);
        const a = qz.cloudBank[k];
        if (a) {
          const lq = qz.localBank[k]?.q || k;
          allRows.push({ q: lq, a, tag: '雲端', cls: '' });
        }
      });
    }
    const kw = norm(qz.bankFilter).toLowerCase();
    const filtered = kw
      ? allRows.filter(r => r.q.toLowerCase().includes(kw) || r.a.toLowerCase().includes(kw))
      : allRows;

    el.innerHTML = `
      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <span class="hub-section-title">雲端試算表題庫連線</span>
          <span class="hub-tag ${hasQuizCustomRelay() ? 'near' : 'exact'}">${hasQuizCustomRelay() ? '自訂連線' : '已內建'}</span>
        </div>
        <div style="font-size:10.5px;color:var(--muted);line-height:1.5;margin-bottom:8px">
          ${hasQuizCustomRelay()
            ? '目前使用你填入的自訂雲端連線（可隨時點「恢復內建」切換回預設題庫）。'
            : '已內建雲端試算表題庫連線，免填網址即可直接同步與回傳；讀取免密碼，若後端有設寫入密碼請於下方填入。'}
        </div>
        <div class="hub-field" style="margin-bottom:8px">
          <label>共用寫入密碼（選填，留空 = 免密碼）</label>
          <div style="display:flex;gap:5px">
            <input type="${qz.showPasscode ? 'text' : 'password'}" data-qz-pass value="${escapeHtml(cfg.passcode || '')}" placeholder="若未設定寫入密碼可留空" style="flex:1" />
            <button type="button" class="hub-btn-sm" style="flex:none" data-qz-toggle-pw>${qz.showPasscode ? '隱藏' : '顯示'}</button>
          </div>
        </div>
        ${qz.customUrlOpen ? `
          <div class="hub-field" style="margin-bottom:8px">
            <label>自訂中繼網址（選填，留空即使用內建）</label>
            <input type="url" data-qz-url value="${escapeHtml(cfg.relayUrl || '')}" placeholder="留空即使用內建雲端題庫" />
          </div>
        ` : ''}
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="hub-btn-sm active" data-qz-save-relay>儲存設定</button>
          <button type="button" class="hub-btn-sm" data-qz-test ${qz.testing ? 'disabled' : ''}>${qz.testing ? '測試中…' : '測試連線'}</button>
          <button type="button" class="hub-btn-sm" data-qz-sync2 ${qz.syncing ? 'disabled' : ''}>立即同步</button>
          <button type="button" class="hub-btn-sm" data-qz-toggle-custom>${qz.customUrlOpen ? '收合進階' : '自訂連線'}</button>
          ${hasQuizCustomRelay() ? '<button type="button" class="hub-btn-sm" data-qz-reset-relay>恢復內建</button>' : ''}
        </div>
        ${(qz.statusText || qz.error) ? `<div style="font-size:10.5px;margin-top:6px;color:${qz.error ? 'var(--danger)' : 'var(--accent)'}">${escapeHtml(qz.error || qz.statusText)}</div>` : ''}
      </div>

      <div class="hub-card">
        <div class="hub-section-title" style="margin-bottom:4px">Gemini 聯網查題金鑰（與交易所共用）</div>
        <div style="font-size:10.5px;color:var(--muted);line-height:1.5;margin-bottom:6px">
          狀態：${hasKey ? '<strong style="color:var(--success)">已設定（共用同一組 API Key）</strong>' : '尚未設定（題庫未命中時可改點「開 Google 搜尋」）'}
        </div>
        <div style="display:flex;gap:5px">
          <input type="${qz.showKeyPlain ? 'text' : 'password'}" class="hub-select" style="flex:1;text-align:left;min-width:0" data-qz-gkey value="${escapeHtml(settings.ex.geminiApiKey || '')}" placeholder="選填：貼上 AIza... 共用金鑰" />
          <button type="button" class="hub-btn-sm" data-qz-toggle-gkey>${qz.showKeyPlain ? '隱' : '顯'}</button>
          <button type="button" class="hub-btn-sm active" data-qz-save-gkey>存</button>
        </div>
      </div>

      <div class="hub-card">
        <div class="hub-section-title" style="margin-bottom:4px">自動化開關</div>
        <div class="hub-setting-row">
          <span>進知識王自動同步雲端</span>
          <button type="button" class="hub-btn-sm ${cfg.autoSyncOnEnter ? 'active' : ''}" data-qz-tgl="autoSyncOnEnter">${cfg.autoSyncOnEnter ? '開啟' : '關閉'}</button>
        </div>
        <div class="hub-setting-row">
          <span>答完 5 題自動上傳試算表</span>
          <button type="button" class="hub-btn-sm ${cfg.autoUploadAfterRound ? 'active' : ''}" data-qz-tgl="autoUploadAfterRound">${cfg.autoUploadAfterRound ? '開啟' : '關閉'}</button>
        </div>
        <div class="hub-setting-row">
          <span>未命中自動用 AI 聯網查</span>
          <button type="button" class="hub-btn-sm ${cfg.autoAiOnMiss ? 'active' : ''}" data-qz-tgl="autoAiOnMiss">${cfg.autoAiOnMiss ? '開啟' : '關閉'}</button>
        </div>
        <div class="hub-setting-row">
          <span>在遊戲選項上高亮推薦</span>
          <button type="button" class="hub-btn-sm ${cfg.highlightOnGame ? 'active' : ''}" data-qz-tgl="highlightOnGame">${cfg.highlightOnGame ? '開啟' : '關閉'}</button>
        </div>
      </div>

      <div class="hub-card">
        <div class="hub-section-title" style="margin-bottom:6px">備份與批次匯入</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="hub-btn-sm" data-qz-export>匯出 JSON</button>
          <button type="button" class="hub-btn-sm" data-qz-import>匯入 JSON</button>
          <button type="button" class="hub-btn-sm active" data-qz-import-cloud ${qz.uploading ? 'disabled' : ''}>全部本機題上傳雲端</button>
          <button type="button" class="hub-btn-sm danger" data-qz-clear-local>清空本機</button>
        </div>
        <input type="file" accept=".json,application/json" style="display:none" data-qz-file-inp />
      </div>

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
          <span class="hub-section-title">題庫檢索（共 ${allRows.length} 筆）</span>
          ${pendingList.length ? `<button type="button" class="hub-btn-sm" data-qz-clear-pending>清待上傳(${pendingList.length})</button>` : ''}
        </div>
        <div class="hub-seg" style="margin-bottom:6px" data-qz-src-seg>
          <button type="button" data-val="all" class="${qz.bankSourceFilter === 'all' ? 'active' : ''}">全部</button>
          <button type="button" data-val="pending" class="${qz.bankSourceFilter === 'pending' ? 'active' : ''}">待上傳(${pendingList.length})</button>
          <button type="button" data-val="local" class="${qz.bankSourceFilter === 'local' ? 'active' : ''}">本機(${localKeys.length})</button>
          <button type="button" data-val="cloud" class="${qz.bankSourceFilter === 'cloud' ? 'active' : ''}">雲端(${cloudKeys.length})</button>
        </div>
        <input type="search" class="hub-select" style="width:100%;text-align:left;margin-bottom:8px" data-qz-search value="${escapeHtml(qz.bankFilter || '')}" placeholder="搜尋題目或答案關鍵字…" />
        ${!filtered.length
          ? '<div style="font-size:11.5px;color:var(--muted);text-align:center;padding:12px">尚無符合條件的題目紀錄。</div>'
          : filtered.slice(0, 40).map(r => `
            <div style="border-bottom:1px solid var(--border);padding:6px 0;font-size:11.5px;line-height:1.45">
              <div style="display:flex;justify-content:space-between;gap:6px">
                <span style="flex:1">${escapeHtml(r.q)}</span>
                <span class="hub-tag ${r.cls}" style="flex:none">${escapeHtml(r.tag)}</span>
              </div>
              <div style="color:var(--accent);font-weight:700;margin-top:2px">→ ${escapeHtml(r.a)}</div>
            </div>
          `).join('') + (filtered.length > 40 ? `<div style="font-size:10.5px;color:var(--muted);text-align:center;padding-top:6px">僅顯示前 40 筆（共 ${filtered.length} 筆），請用上方搜尋框縮小範圍。</div>` : '')
        }
      </div>
    `;

    el.querySelector('[data-qz-toggle-pw]')?.addEventListener('click', () => {
      qz.showPasscode = !qz.showPasscode;
      renderQuizBank();
    });
    el.querySelector('[data-qz-toggle-custom]')?.addEventListener('click', () => {
      qz.customUrlOpen = !qz.customUrlOpen;
      renderQuizBank();
    });
    el.querySelector('[data-qz-reset-relay]')?.addEventListener('click', () => {
      settings.quiz.relayUrl = '';
      qz.customUrlOpen = false;
      saveSettings();
      qz.error = '';
      qz.statusText = '已恢復使用內建雲端題庫連線。';
      addLog(`[知識王] ${qz.statusText}`);
      renderQuizBank();
      renderQuizLive();
    });
    el.querySelector('[data-qz-save-relay]')?.addEventListener('click', () => {
      const urlInp = el.querySelector('[data-qz-url]');
      const nextPass = (el.querySelector('[data-qz-pass]')?.value || '').trim();
      let nextUrl = settings.quiz.relayUrl || '';
      if (urlInp) {
        nextUrl = (urlInp.value || '').trim();
        if (nextUrl && !/^https:\/\/script\.(google|googleusercontent)\.com\//i.test(nextUrl)) {
          qz.error = '自訂網址格式不正確，請輸入有效的網頁應用程式網址（結尾 /exec）。';
          renderQuizBank();
          return;
        }
        if (nextUrl && nextUrl === decodeQuizDefaultRelay()) {
          nextUrl = '';
        }
      }
      settings.quiz.relayUrl = nextUrl;
      settings.quiz.passcode = nextPass;
      saveSettings();
      qz.error = '';
      qz.statusText = nextUrl ? '已儲存自訂雲端連線與寫入密碼設定。' : '已儲存設定（使用內建雲端題庫連線）。';
      addLog(`[知識王] ${qz.statusText}`);
      renderQuizBank();
      renderQuizLive();
    });
    el.querySelector('[data-qz-test]')?.addEventListener('click', () => testQuizRelayPing());
    el.querySelector('[data-qz-sync2]')?.addEventListener('click', () => syncQuizCloudBank({ silent: false }));
    el.querySelector('[data-qz-toggle-gkey]')?.addEventListener('click', () => {
      qz.showKeyPlain = !qz.showKeyPlain;
      renderQuizBank();
    });
    el.querySelector('[data-qz-save-gkey]')?.addEventListener('click', () => {
      settings.ex.geminiApiKey = (el.querySelector('[data-qz-gkey]')?.value || '').trim();
      saveSettings();
      addLog(`[知識王] ${settings.ex.geminiApiKey ? '已儲存共用 Gemini API Key。' : '已清空 Gemini API Key。'}`);
      renderQuizBank();
      renderQuizLive();
    });
    el.querySelectorAll('[data-qz-tgl]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.qzTgl;
        settings.quiz[k] = !settings.quiz[k];
        saveSettings();
        if (k === 'highlightOnGame') applyQuizOptionHighlight();
        renderQuizBank();
        renderQuizLive();
      });
    });
    el.querySelector('[data-qz-export]')?.addEventListener('click', () => exportQuizBankJson());
    const fileInp = el.querySelector('[data-qz-file-inp]');
    el.querySelector('[data-qz-import]')?.addEventListener('click', () => fileInp?.click());
    fileInp?.addEventListener('change', ev => {
      const f = ev.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => importQuizBankJsonText(String(reader.result || ''));
      reader.readAsText(f, 'utf-8');
      ev.target.value = '';
    });
    el.querySelector('[data-qz-import-cloud]')?.addEventListener('click', () => uploadAllLocalQuizToCloud());
    el.querySelector('[data-qz-clear-pending]')?.addEventListener('click', () => {
      if (!window.confirm('確定清空待上傳佇列嗎？（不會刪除本機題庫）')) return;
      qz.pendingQueue = [];
      saveQuizPending();
      renderQuizBank();
      renderQuizLive();
      renderNav();
    });
    el.querySelector('[data-qz-clear-local]')?.addEventListener('click', () => {
      if (!window.confirm('確定清空本機知識王題庫嗎？（不會影響 Google 試算表雲端資料）')) return;
      qz.localBank = {};
      qz.capturedKeysThisSession = {};
      saveQuizLocalBank();
      renderQuizBank();
      renderQuizLive();
      renderNav();
    });
    el.querySelectorAll('[data-qz-src-seg] button').forEach(btn => {
      btn.addEventListener('click', () => {
        qz.bankSourceFilter = btn.dataset.val;
        renderQuizBank();
      });
    });
    el.querySelector('[data-qz-search]')?.addEventListener('input', ev => {
      qz.bankFilter = ev.target.value || '';
      const pos = ev.target.selectionStart;
      renderQuizBank();
      const ref = dom.views?.quiz_bank?.querySelector('[data-qz-search]');
      if (ref) {
        ref.focus();
        try { ref.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    });
  }

  /* ==========================================================================
   * 9.8 GitHub 自動檢查更新引擎（現況 Raw＋快取優先；CSP/錯誤切換 jsDelivr／GitHub Pages）
   * ========================================================================== */
  function getUpdaterConfig() {
    return { ...DEFAULT_UPDATE_CONFIG };
  }

  function isAppBusyForAutoReload() {
    return !!(state.running || state.ex.running || state.ex.busy || state.ex.syncingOrders || state.ex.entering || state.boss.running || state.boss.busy || state.quiz.uploading || state.quiz.aiLoading);
  }

  function isUpdaterConfigured(cfg = getUpdaterConfig()) {
    return !!((cfg.owner && cfg.repo && !/^YOUR_/i.test(cfg.owner) && !/^YOUR_/i.test(cfg.repo)) || cfg.pagesBase || cfg.cdnScriptUrl);
  }

  function syncUpdaterConfigToMeta() {
    const meta = bootReadMeta();
    meta.config = getUpdaterConfig();
    bootWriteMeta(meta);
  }

  function buildVersionCheckUrls(cfg = getUpdaterConfig()) {
    const list = [];
    const push = (label, url) => {
      if (url && /^https:\/\//i.test(url) && !/YOUR_(GITHUB_USER|REPO)/i.test(url) && !list.some(x => x.url === url)) list.push({ label, url });
    };
    const vp = cfg.versionPath || 'version.json';
    if (cfg.owner && cfg.repo) {
      push('GitHub Raw', `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${vp}`);
      push('jsDelivr CDN', `https://cdn.jsdelivr.net/gh/${cfg.owner}/${cfg.repo}@${cfg.branch}/${vp}`);
      const pBase = cfg.pagesBase || `https://${cfg.owner}.github.io/${cfg.repo}`;
      push('GitHub Pages', `${pBase}/${vp}`);
    } else if (cfg.pagesBase) {
      push('GitHub Pages', `${cfg.pagesBase}/${vp}`);
    }
    return list;
  }

  function buildScriptDownloadUrls(remoteInfo = null, cfg = getUpdaterConfig()) {
    const list = [];
    const push = (label, url) => {
      if (url && /^https:\/\//i.test(url) && !/YOUR_(GITHUB_USER|REPO)/i.test(url) && !list.some(x => x.url === url)) list.push({ label, url });
    };
    const sp = cfg.scriptPath || 'szg-helper.user.js';
    // 路徑 1：現況優先（Raw）
    if (remoteInfo?.url) push('指定來源', remoteInfo.url);
    if (cfg.owner && cfg.repo) {
      push('GitHub Raw', `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${sp}`);
    }
    // 路徑 2：jsDelivr ／ GitHub Pages（可作為 fetch 備援，亦可供 <script src> 直載）
    if (remoteInfo?.cdnUrl) push('jsDelivr CDN', remoteInfo.cdnUrl);
    if (cfg.cdnScriptUrl) push('jsDelivr CDN', cfg.cdnScriptUrl);
    if (cfg.owner && cfg.repo) {
      push('jsDelivr CDN', `https://cdn.jsdelivr.net/gh/${cfg.owner}/${cfg.repo}@${cfg.branch}/${sp}`);
    }
    if (remoteInfo?.pagesUrl) push('GitHub Pages', remoteInfo.pagesUrl);
    if (cfg.owner && cfg.repo) {
      const pBase = cfg.pagesBase || `https://${cfg.owner}.github.io/${cfg.repo}`;
      push('GitHub Pages', `${pBase}/${sp}`);
    } else if (cfg.pagesBase) {
      push('GitHub Pages', `${cfg.pagesBase}/${sp}`);
    }
    return list;
  }

  function buildScriptSrcFallbackList(remoteInfo = null, cfg = getUpdaterConfig()) {
    // <script src> 僅使用具備正確 JS MIME 的網址（排除 raw.githubusercontent.com）
    return buildScriptDownloadUrls(remoteInfo, cfg)
      .filter(x => !/^https:\/\/raw\.githubusercontent\.com\//i.test(x.url))
      .map(x => x.url);
  }

  function safeRefreshSettingsDrawerIfOpen() {
    if (state.drawer !== 'settings') return;
    const act = document.activeElement;
    if (act && dom.settingsDrawer?.contains(act) && /^(INPUT|SELECT|TEXTAREA)$/.test(act.tagName)) return;
    renderSettingsDrawer();
  }

  function activeSourceLabel() {
    const rt = window.__szgHubRuntime;
    const s = rt?.activeSource || 'local';
    if (s === 'cache') return '本機快取';
    if (s === 'jsdelivr') return 'jsDelivr 第二路徑';
    if (s === 'pages') return 'GitHub Pages 第二路徑';
    if (s === 'remote-script') return '外部腳本第二路徑';
    return '本機內建檔';
  }

  async function fetchTextWithTimeout(url, timeoutMs = 6500) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}t=${Date.now()}`, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function checkForUpdates(opts = {}) {
    const up = state.updater;
    const cfg = getUpdaterConfig();
    if (up.checking || up.updating) return null;
    if (!isUpdaterConfigured(cfg)) {
      if (!opts.silent) {
        up.error = '尚未填寫 GitHub 帳號與 repo 名稱。';
        renderUpdateBanner();
        if (state.drawer === 'settings') renderSettingsDrawer();
      }
      return null;
    }

    const targets = buildVersionCheckUrls(cfg);
    if (!targets.length) return null;

    up.checking = true;
    up.error = '';
    if (!opts.silent) {
      up.statusText = '正在檢查新版…';
      safeRefreshSettingsDrawerIfOpen();
    }

    const errors = [];
    try {
      let info = null;
      let hitLabel = '';
      for (const t of targets) {
        try {
          const txt = await fetchTextWithTimeout(t.url, 6000);
          const parsed = JSON.parse(txt);
          if (parsed && typeof parsed.version === 'string' && /^[0-9]+(?:\.[0-9]+)*/.test(parsed.version.replace(/^v/i, ''))) {
            info = {
              version: parsed.version.replace(/^v/i, '').trim(),
              note: String(parsed.note || '').trim().slice(0, 140),
              url: typeof parsed.url === 'string' ? parsed.url.trim() : '',
              cdnUrl: typeof parsed.cdnUrl === 'string' ? parsed.cdnUrl.trim() : '',
              pagesUrl: typeof parsed.pagesUrl === 'string' ? parsed.pagesUrl.trim() : ''
            };
            hitLabel = t.label;
            break;
          }
          throw new Error('version.json 缺少有效的 version 欄位');
        } catch (err) {
          errors.push(`${t.label}: ${err?.message || err}`);
        }
      }

      up.lastCheckedAt = Date.now();
      if (!info) {
        throw new Error(errors.join('；') || '無法讀取遠端 version.json');
      }

      up.lastChannel = hitLabel;
      const meta = bootReadMeta();
      meta.config = cfg;
      meta.lastCheckedAt = up.lastCheckedAt;
      bootWriteMeta(meta);

      if (bootCmpVer(info.version, VERSION) > 0) {
        up.available = { ...info, checkedFrom: hitLabel };
        up.statusText = `發現新版 v${info.version}（經由 ${hitLabel}）`;
        if (opts.manual && settings.updater.dismissedVersion === info.version) {
          settings.updater.dismissedVersion = '';
          saveSettings();
        }
        addLog(`偵測到小幫手新版 v${info.version}（來源：${hitLabel}）${info.note ? `｜${info.note}` : ''}`);
        if (settings.updater.autoApply && up.autoTriedVersion !== info.version) {
          if (isAppBusyForAutoReload()) {
            up.statusText = `發現新版 v${info.version}（目前作業中，待閒置或手動點擊更新）`;
            addLog(`已開啟自動更新，但目前有交易／作業進行中，暫緩自動重整（可稍後按「立即更新」）。`);
          } else {
            up.autoTriedVersion = info.version;
            up.checking = false;
            renderUpdateBanner();
            safeRefreshSettingsDrawerIfOpen();
            await performUpdateNow({ autoTriggered: true });
            return up.available;
          }
        }
      } else {
        up.available = null;
        up.statusText = `目前已是最新版本 v${VERSION}（經由 ${hitLabel} 核對）`;
        if (!opts.silent) addLog(up.statusText);
      }
      return up.available;
    } catch (err) {
      const msg = err?.message || String(err);
      up.error = msg;
      up.statusText = `檢查更新失敗：${msg}`;
      if (!opts.silent) addLog(`檢查更新失敗：${msg}`);
      return null;
    } finally {
      up.checking = false;
      renderUpdateBanner();
      safeRefreshSettingsDrawerIfOpen();
    }
  }

  function maybeBackgroundCheckUpdate(trigger = 'expand') {
    if (!settings.updater.autoCheck) return;
    if (state.updater.checking || state.updater.updating) return;
    const minGapMs = 60 * 1000;
    if (Date.now() - (state.updater.lastCheckedAt || 0) < minGapMs) return;
    checkForUpdates({ silent: true });
  }

  function reloadPageAfterUpdate(targetVer = '') {
    try { sessionStorage.setItem('szg_hub_reload_once_v2', targetVer || '1'); } catch (_) { /* ignore */ }
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('_szg_u', String(Date.now()));
      window.location.assign(u.toString());
      return;
    } catch (_) { /* ignore */ }
    window.location.reload();
  }

  async function performUpdateNow(opts = {}) {
    const up = state.updater;
    if (up.updating) return;
    const cfg = getUpdaterConfig();

    up.updating = true;
    up.error = '';
    up.statusText = '正在下載最新版本…';
    renderUpdateBanner();
    if (state.drawer === 'settings') renderSettingsDrawer();
    setStatus('正在下載並驗證小幫手新版…');

    const remoteInfo = up.available;
    const targetVer = remoteInfo?.version || '';
    const downloadList = buildScriptDownloadUrls(remoteInfo, cfg);
    const fallbackSrcUrls = buildScriptSrcFallbackList(remoteInfo, cfg);

    let downloadedCode = '';
    let downloadedVer = '';
    let usedLabel = '';
    const errors = [];

    for (const d of downloadList) {
      try {
        up.statusText = `正在從 ${d.label} 下載…`;
        renderUpdateBanner();
        const code = await fetchTextWithTimeout(d.url, 12000);
        if (!code || !code.includes('__szgMarketHubLoaded') || !code.includes('// ==UserScript==')) {
          throw new Error('檔案內容不完整或非小幫手腳本');
        }
        const pVer = bootParseVer(code);
        if (!pVer) throw new Error('找不到 @version 標頭');
        if (targetVer && bootCmpVer(pVer, targetVer) < 0) {
          throw new Error(`CDN 仍為舊版 v${pVer}（預期 v${targetVer}）`);
        }
        if (bootCmpVer(pVer, VERSION) <= 0 && !targetVer) {
          throw new Error(`遠端版本 v${pVer} 未高於目前 v${VERSION}`);
        }
        downloadedCode = code;
        downloadedVer = pVer;
        usedLabel = d.label;
        break;
      } catch (err) {
        errors.push(`${d.label}: ${err?.message || err}`);
      }
    }

    try {
      // 狀況 A：三條 fetch 路徑全失敗（可能為 CSP connect-src 攔截或網路異常）→ 自動更新時不彈 confirm，手動點擊時詢問是否切換第二路徑
      if (!downloadedCode) {
        const joinedErr = errors.join('；') || '無法下載更新檔';
        if (fallbackSrcUrls.length && targetVer && !opts.autoTriggered) {
          const trySecondPath = window.confirm(
            `直接下載更新失敗（可能受網站 CSP 或 CDN 快取影響）：\n${joinedErr}\n\n` +
            `是否改用「第二路徑（jsDelivr ／ GitHub Pages）」以 <script> 方式在重新整理後載入 v${targetVer}？\n` +
            `（若第二路徑也被擋，系統會自動退回目前的內建版，不會壞掉）`
          );
          if (trySecondPath) {
            const meta = bootReadMeta();
            meta.config = cfg;
            meta.mode = 'script';
            meta.version = targetVer;
            meta.scriptUrl = fallbackSrcUrls[0];
            meta.fallbackUrls = fallbackSrcUrls.slice(1);
            meta.scriptFailCount = 0;
            meta.savedAt = Date.now();
            meta.lastError = 'fetch 失敗，手動切換第二路徑';
            bootWriteMeta(meta);
            try { localStorage.removeItem(UPDATE_CACHE_KEY); } catch (_) { /* ignore */ }
            addLog(`已切換為第二路徑 <script> 模式（${fallbackSrcUrls[0]}），即將重新整理…`);
            setStatus(`切換第二路徑載入 v${targetVer}，重新整理中…`);
            await sleep(450);
            reloadPageAfterUpdate(targetVer);
            return;
          }
        }
        throw new Error(joinedErr);
      }

      // 狀況 B：成功下載 → 用 new Function 只編譯不執行，驗證語法與 CSP unsafe-eval 是否放行
      let evalBlockedByCsp = false;
      try {
        // eslint-disable-next-line no-new-func
        new Function(downloadedCode);
      } catch (err) {
        const msg = String(err?.message || err || '');
        if (err?.name === 'EvalError' || /Content Security Policy|unsafe-eval|prohibited|CSP/i.test(msg)) {
          evalBlockedByCsp = true;
        } else {
          throw new Error(`下載的腳本語法異常（已取消套用）：${msg}`);
        }
      }

      const meta = bootReadMeta();
      meta.config = cfg;
      meta.version = downloadedVer;
      meta.note = remoteInfo?.note || '';
      meta.scriptUrl = fallbackSrcUrls[0] || '';
      meta.fallbackUrls = fallbackSrcUrls.slice(1);
      meta.savedAt = Date.now();
      meta.bootFailCount = 0;
      meta.scriptFailCount = 0;
      meta.failedVersion = '';

      if (evalBlockedByCsp) {
        // CSP 擋住 unsafe-eval → 自動切換為第二路徑（jsDelivr / GitHub Pages）
        if (!fallbackSrcUrls.length) {
          throw new Error('偵測到 CSP 阻擋本機快取執行，且未設定 jsDelivr / GitHub Pages 第二路徑網址');
        }
        meta.mode = 'script';
        meta.justUpdatedTo = downloadedVer;
        meta.justUpdatedAt = Date.now();
        meta.lastError = 'CSP 阻擋 new Function，自動改走第二路徑';
        bootWriteMeta(meta);
        try { localStorage.removeItem(UPDATE_CACHE_KEY); } catch (_) { /* ignore */ }
        addLog(`偵測到網站 CSP 限制本機快取，已自動切換為第二路徑（jsDelivr／GitHub Pages）載入 v${downloadedVer}。`);
        setStatus(`改走第二路徑載入 v${downloadedVer}，即將重新整理…`);
        await sleep(600);
        reloadPageAfterUpdate(downloadedVer);
        return;
      }

      // 正常寫入本機快取（Path 1）；寫入後立即讀回核對長度，異常或空間不足自動改走第二路徑！
      try {
        const cleanCode = String(downloadedCode || '').replace(/^﻿/, '');
        localStorage.setItem(UPDATE_CACHE_KEY, cleanCode);
        const verifyRead = localStorage.getItem(UPDATE_CACHE_KEY) || '';
        if (verifyRead.length !== cleanCode.length || bootParseVer(verifyRead) !== downloadedVer) {
          try { localStorage.removeItem(UPDATE_CACHE_KEY); } catch (_) { /* ignore */ }
          throw new Error(`快取讀回驗證不符（寫入 ${cleanCode.length}，讀回 ${verifyRead.length}）`);
        }
        meta.mode = 'cache';
        meta.lastError = '';
        meta.justUpdatedTo = downloadedVer;
        meta.justUpdatedAt = Date.now();
        bootWriteMeta(meta);
        addLog(`已從 ${usedLabel} 下載並驗證 v${downloadedVer}（快取讀回確認完成），即將導航重載…`);
        setStatus(`已更新至 v${downloadedVer}，重新載入中…`);
        await sleep(350);
        reloadPageAfterUpdate(downloadedVer);
        return;
      } catch (storageErr) {
        if (!fallbackSrcUrls.length) {
          throw new Error(`本機快取寫入失敗（空間可能已滿）：${storageErr?.message || storageErr}`);
        }
        meta.mode = 'script';
        meta.lastError = `localStorage 空間不足，自動改走第二路徑`;
        bootWriteMeta(meta);
        addLog(`localStorage 空間不足，已自動切換為第二路徑（jsDelivr／GitHub Pages）載入 v${downloadedVer}。`);
        setStatus(`空間不足，改走第二路徑載入 v${downloadedVer}…`);
        await sleep(600);
        reloadPageAfterUpdate(downloadedVer);
      }
    } catch (err) {
      up.error = err?.message || String(err);
      up.statusText = `更新未完成：${up.error}`;
      addLog(`自動更新失敗：${up.error}`);
      setStatus(`更新失敗：${up.error}`);
    } finally {
      up.updating = false;
      renderUpdateBanner();
      safeRefreshSettingsDrawerIfOpen();
    }
  }

  function clearCachedUpdate() {
    if (!window.confirm(`確定清除自動更新快取並退回檔案內建版 v${window.__szgHubRuntime?.baseVersion || VERSION}？`)) return;
    try { localStorage.removeItem(UPDATE_CACHE_KEY); } catch (_) { /* ignore */ }
    const meta = bootReadMeta();
    meta.mode = 'cache';
    meta.version = window.__szgHubRuntime?.baseVersion || VERSION;
    meta.bootFailCount = 0;
    meta.scriptFailCount = 0;
    meta.failedVersion = '';
    meta.lastError = '';
    bootWriteMeta(meta);
    reloadPageAfterUpdate('');
  }

  function renderUpdateBanner() {
    const bar = dom.updateBar;
    const up = state.updater;
    const av = up.available;
    const hasUpdate = !!(av && bootCmpVer(av.version, VERSION) > 0);
    const showBar = hasUpdate && settings.updater.dismissedVersion !== av.version;

    // 亮燈提醒：只要偵測到新版，懸浮球、精簡條、齒輪按鈕與版號都會持續亮燈（就算暫時隱藏橫幅）
    dom.orb?.classList.toggle('has-update', hasUpdate);
    dom.pill?.classList.toggle('has-update', hasUpdate);
    dom.settingsBtn?.classList.toggle('has-update', hasUpdate);
    if (dom.verEl) {
      dom.verEl.innerHTML = hasUpdate
        ? `v${escapeHtml(VERSION)} <span class="hub-ver-new"><span class="hub-upd-dot"></span>有新版</span>`
        : `v${escapeHtml(VERSION)}`;
    }
    if (!bar) return;
    if (!showBar) {
      bar.style.display = 'none';
      bar.innerHTML = '';
      return;
    }

    bar.style.display = 'flex';
    bar.innerHTML = `
      <div style="min-width:0;flex:1">
        <div style="font-weight:800;font-size:12px;color:var(--accent);display:flex;align-items:center;gap:5px">
          <span class="hub-upd-dot"></span>
          <span>有新版 v${escapeHtml(av.version)}</span>
          <span style="font-weight:600;color:var(--muted);font-size:10.5px">${escapeHtml(av.checkedFrom || '')}</span>
        </div>
        ${av.note ? `<div style="font-size:10.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(av.note)}</div>` : ''}
        ${up.error ? `<div style="font-size:10.5px;color:var(--danger);margin-top:2px">${escapeHtml(up.error)}</div>` : ''}
      </div>
      <div style="display:flex;gap:5px;flex:none;align-items:center">
        <button type="button" class="hub-btn-sm active" style="padding:5px 9px;background:var(--accent);color:var(--accent-text);border-color:transparent" data-upd-go ${up.updating ? 'disabled' : ''}>${up.updating ? '更新中…' : '立即更新'}</button>
        <button type="button" class="hub-btn-sm" style="padding:5px 7px" data-upd-hide title="暫時隱藏橫幅（齒輪仍亮燈）" ${up.updating ? 'disabled' : ''}>×</button>
      </div>
    `;
    bar.querySelector('[data-upd-go]')?.addEventListener('click', () => performUpdateNow({ autoTriggered: false }));
    bar.querySelector('[data-upd-hide]')?.addEventListener('click', () => {
      settings.updater.dismissedVersion = av.version;
      saveSettings();
      renderUpdateBanner();
    });
  }

  /* ==========================================================================
   * 10. 介面設計與渲染（響應式浮動側欄 + 雙模組分頁 + 4 主題 + 懸浮球）
   * ========================================================================== */
  let rootEl = null;
  const dom = {};

  function addLog(msg) {
    const t = new Date().toLocaleTimeString('zh-TW', { hour12: false });
    const line = `[${t}] ${msg}`;
    state.logs.push(line);
    if (state.logs.length > 800) state.logs.shift();
    if (dom.logPre) {
      dom.logPre.textContent = state.logs.join('\n');
      dom.logPre.scrollTop = dom.logPre.scrollHeight;
    }
  }

  function setStatus(text, done = null, total = null) {
    if (dom.statusText) dom.statusText.textContent = text;
    if (dom.pillStatus) dom.pillStatus.textContent = text;
    if (dom.progressFill && done != null && total != null) {
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      dom.progressFill.style.width = `${pct}%`;
    }
  }

  function buildStyles() {
    return `
      #${ROOT_ID} {
        --bg: rgba(15, 23, 42, 0.94);
        --surface: rgba(30, 41, 59, 0.86);
        --surface-2: rgba(51, 65, 85, 0.55);
        --border: rgba(148, 163, 184, 0.22);
        --text: #f1f5f9;
        --muted: #94a3b8;
        --accent: #38bdf8;
        --accent-2: #818cf8;
        --accent-text: #0f172a;
        --accent-soft: rgba(56, 189, 248, 0.16);
        --success: #34d399;
        --success-soft: rgba(52, 211, 153, 0.16);
        --warn: #fbbf24;
        --warn-soft: rgba(251, 191, 36, 0.16);
        --danger: #f87171;
        --danger-soft: rgba(248, 113, 113, 0.16);
        --shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "Microsoft JhengHei", sans-serif;
        font-size: 13px;
        line-height: 1.45;
        color: var(--text);
        box-sizing: border-box;
      }
      #${ROOT_ID} *, #${ROOT_ID} *::before, #${ROOT_ID} *::after { box-sizing: border-box; }
      #${ROOT_ID}[data-theme="ivory"] {
        --bg: rgba(248, 250, 252, 0.96);
        --surface: #ffffff;
        --surface-2: #f1f5f9;
        --border: rgba(15, 23, 42, 0.11);
        --text: #0f172a;
        --muted: #64748b;
        --accent: #2563eb;
        --accent-2: #4f46e5;
        --accent-text: #ffffff;
        --accent-soft: rgba(37, 99, 235, 0.11);
        --success: #059669;
        --success-soft: rgba(5, 150, 105, 0.12);
        --warn: #d97706;
        --warn-soft: rgba(217, 119, 6, 0.12);
        --danger: #dc2626;
        --danger-soft: rgba(220, 38, 38, 0.12);
        --shadow: 0 18px 44px rgba(15, 23, 42, 0.18);
      }
      #${ROOT_ID}[data-theme="amber"] {
        --bg: rgba(255, 251, 242, 0.97);
        --surface: #ffffff;
        --surface-2: #fef3c7;
        --border: rgba(180, 83, 9, 0.18);
        --text: #3b2314;
        --muted: #8c6239;
        --accent: #d97706;
        --accent-2: #ea580c;
        --accent-text: #ffffff;
        --accent-soft: rgba(217, 119, 6, 0.14);
        --success: #15803d;
        --success-soft: rgba(21, 128, 61, 0.13);
        --warn: #b45309;
        --warn-soft: rgba(180, 83, 9, 0.14);
        --danger: #b91c1c;
        --danger-soft: rgba(185, 28, 28, 0.12);
        --shadow: 0 18px 44px rgba(120, 53, 15, 0.22);
      }
      #${ROOT_ID}[data-theme="jade"] {
        --bg: rgba(240, 253, 244, 0.97);
        --surface: #ffffff;
        --surface-2: #dcfce7;
        --border: rgba(21, 128, 61, 0.18);
        --text: #143322;
        --muted: #4b745d;
        --accent: #059669;
        --accent-2: #0d9488;
        --accent-text: #ffffff;
        --accent-soft: rgba(5, 150, 105, 0.13);
        --success: #047857;
        --success-soft: rgba(4, 120, 87, 0.13);
        --warn: #b45309;
        --warn-soft: rgba(180, 83, 9, 0.13);
        --danger: #dc2626;
        --danger-soft: rgba(220, 38, 38, 0.12);
        --shadow: 0 18px 44px rgba(6, 78, 59, 0.18);
      }

      #${ROOT_ID} .hub-shell {
        position: fixed;
        top: 16px;
        right: 16px;
        bottom: 16px;
        width: 420px;
        max-width: calc(100vw - 32px);
        z-index: 2147483000;
        display: flex;
        flex-direction: column;
        background: var(--bg);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        border: 1px solid var(--border);
        border-radius: 20px;
        box-shadow: var(--shadow);
        overflow: hidden;
      }
      @media (max-width: 640px) {
        #${ROOT_ID} .hub-shell {
          top: auto;
          left: 0;
          right: 0;
          bottom: 0;
          width: 100%;
          max-width: 100%;
          height: 86dvh;
          border-radius: 22px 22px 0 0;
          border-bottom: 0;
          padding-bottom: env(safe-area-inset-bottom, 0px);
        }
      }
      #${ROOT_ID}.is-min .hub-shell { display: none; }

      #${ROOT_ID} .hub-orb {
        position: fixed;
        right: 18px;
        bottom: 24px;
        z-index: 2147483001;
        width: 54px;
        height: 54px;
        border-radius: 50%;
        border: 2px solid var(--accent);
        background: linear-gradient(135deg, var(--accent), var(--accent-2));
        color: var(--accent-text);
        font-weight: 900;
        font-size: 12.5px;
        letter-spacing: 0.02em;
        white-space: nowrap;
        display: none;
        align-items: center;
        justify-content: center;
        cursor: grab;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.38);
        user-select: none;
        touch-action: none;
      }
      #${ROOT_ID} .hub-orb.running { animation: szgPulse 1.5s infinite; }
      #${ROOT_ID} .hub-orb.has-update::after,
      #${ROOT_ID} .hub-pill.has-update::after {
        content: '';
        position: absolute;
        top: 1px;
        right: 1px;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: var(--warn);
        border: 2px solid var(--bg);
        box-shadow: 0 0 8px var(--warn);
        animation: szgUpdBlink 1.6s infinite;
      }
      #${ROOT_ID} .hub-icon-btn.has-update::after {
        content: '';
        position: absolute;
        top: -2px;
        right: -2px;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: var(--warn);
        border: 1.5px solid var(--bg);
        box-shadow: 0 0 7px var(--warn);
        animation: szgUpdBlink 1.6s infinite;
      }
      #${ROOT_ID} .hub-upd-dot {
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--warn);
        box-shadow: 0 0 7px var(--warn);
        flex: none;
        animation: szgUpdBlink 1.6s infinite;
      }
      #${ROOT_ID} .hub-ver-new {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        font-size: 10px;
        font-weight: 800;
        color: var(--warn);
        margin-left: 3px;
      }
      @keyframes szgUpdBlink {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(0.86); }
      }
      #${ROOT_ID} .hub-update-bar {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 12px;
        background: var(--accent-soft);
        border-bottom: 1px solid var(--border);
        flex: none;
      }
      @keyframes szgPulse {
        0%, 100% { box-shadow: 0 0 0 0 var(--accent-soft), 0 10px 28px rgba(0,0,0,.38); }
        50% { box-shadow: 0 0 0 12px transparent, 0 10px 28px rgba(0,0,0,.38); }
      }
      #${ROOT_ID} .hub-pill {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 2147483001;
        display: none;
        align-items: center;
        gap: 10px;
        padding: 10px 14px;
        border-radius: 999px;
        background: var(--bg);
        backdrop-filter: blur(14px);
        border: 1px solid var(--border);
        box-shadow: var(--shadow);
        color: var(--text);
        cursor: pointer;
        max-width: calc(100vw - 32px);
      }
      #${ROOT_ID}.is-min[data-collapse="orb"] .hub-orb { display: flex; }
      #${ROOT_ID}.is-min[data-collapse="pill"] .hub-pill { display: flex; }

      #${ROOT_ID} .hub-header {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 14px 8px;
        border-bottom: 1px solid var(--border);
        flex: none;
      }
      #${ROOT_ID} .hub-brand {
        min-width: 44px;
        height: 32px;
        padding: 0 6px;
        border-radius: 10px;
        background: linear-gradient(135deg, var(--accent), var(--accent-2));
        color: var(--accent-text);
        font-weight: 900;
        font-size: 11px;
        letter-spacing: 0.02em;
        white-space: nowrap;
        display: flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }
      #${ROOT_ID} .hub-title-wrap { min-width: 0; flex: 1; }
      #${ROOT_ID} .hub-title { font-weight: 800; font-size: 14px; display: flex; align-items: center; gap: 6px; }
      #${ROOT_ID} .hub-ver { font-size: 11px; color: var(--muted); font-weight: 600; }
      #${ROOT_ID} .hub-char {
        font-size: 11px;
        color: var(--accent);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #${ROOT_ID} .hub-icon-btn {
        position: relative;
        width: 32px;
        height: 32px;
        border-radius: 9px;
        border: 1px solid var(--border);
        background: var(--surface);
        color: var(--text);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-size: 14px;
        flex: none;
      }
      #${ROOT_ID} .hub-icon-btn.active {
        background: var(--accent-soft);
        border-color: var(--accent);
        color: var(--accent);
      }

      #${ROOT_ID} .hub-module-bar {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 5px;
        padding: 8px 10px 6px;
        border-bottom: 1px solid var(--border);
        flex: none;
        background: var(--bg);
      }
      #${ROOT_ID} .hub-mod-btn {
        border: 1px solid var(--border);
        background: var(--surface);
        color: var(--muted);
        border-radius: 10px;
        padding: 7px 4px;
        font-size: 11.5px;
        white-space: nowrap;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        transition: all .15s;
      }
      #${ROOT_ID} .hub-mod-btn.active {
        background: linear-gradient(135deg, var(--accent), var(--accent-2));
        border-color: transparent;
        color: var(--accent-text);
      }
      #${ROOT_ID} .hub-live-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--success);
        box-shadow: 0 0 8px var(--success);
      }
      #${ROOT_ID} .hub-nav {
        display: flex;
        gap: 4px;
        padding: 6px 12px;
        border-bottom: 1px solid var(--border);
        flex: none;
      }
      #${ROOT_ID} .hub-form-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-top: 8px;
        align-items: end;
      }
      #${ROOT_ID} .hub-field {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      #${ROOT_ID} .hub-field label {
        display: block;
        font-size: 11px;
        color: var(--muted);
        margin-bottom: 4px;
        font-weight: 700;
        line-height: 1.3;
      }
      #${ROOT_ID} .hub-field input,
      #${ROOT_ID} .hub-field select,
      #${ROOT_ID} .hub-field .hub-field-btn,
      #${ROOT_ID} .hub-field > .hub-btn-sm {
        width: 100%;
        height: 36px;
        min-height: 36px;
        max-height: 36px;
        margin: 0;
        padding: 0 10px;
        border-radius: 9px;
        font-size: 12px;
        font-weight: 700;
        line-height: 34px;
        vertical-align: middle;
        box-sizing: border-box;
      }
      #${ROOT_ID} .hub-field input,
      #${ROOT_ID} .hub-field select {
        background-color: var(--surface-2);
        border: 1px solid var(--border);
        color: var(--text);
      }
      #${ROOT_ID} .hub-field select {
        -webkit-appearance: none;
        appearance: none;
        line-height: normal;
        padding: 0 26px 0 10px;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 10l5-5 5 5'/%3E%3Cpath d='M7 14l5 5 5-5'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: right 8px center;
        background-size: 12px 12px;
      }
      #${ROOT_ID} .hub-field .hub-field-btn,
      #${ROOT_ID} .hub-field > .hub-btn-sm {
        display: block;
        width: 100%;
        line-height: 34px;
        text-align: center;
        padding: 0 8px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #${ROOT_ID} .hub-ex-price {
        font-size: 22px;
        font-weight: 900;
        letter-spacing: -0.02em;
      }
      #${ROOT_ID} .hub-pnl-pos { color: var(--success); }
      #${ROOT_ID} .hub-pnl-neg { color: var(--danger); }
      #${ROOT_ID} .hub-tab {
        flex: 1;
        border: 0;
        background: transparent;
        color: var(--muted);
        padding: 7px 4px;
        border-radius: 10px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        transition: all .15s;
      }
      #${ROOT_ID} .hub-tab.active {
        background: var(--accent-soft);
        color: var(--accent);
      }
      #${ROOT_ID} .hub-tab-badge {
        font-size: 10px;
        padding: 1px 5px;
        border-radius: 99px;
        background: var(--surface-2);
        color: var(--text);
      }

      #${ROOT_ID} .hub-body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 12px 14px;
        -webkit-overflow-scrolling: touch;
        position: relative;
      }

      #${ROOT_ID} .hub-card {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 14px;
        padding: 12px;
        margin-bottom: 10px;
      }
      #${ROOT_ID} .hub-card.muted-card { opacity: 0.62; }
      #${ROOT_ID} .hub-kpi-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-bottom: 10px;
      }
      #${ROOT_ID} .hub-kpi {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 9px 8px;
        text-align: center;
      }
      #${ROOT_ID} .hub-kpi strong { display: block; font-size: 16px; color: var(--text); }
      #${ROOT_ID} .hub-kpi span { font-size: 11px; color: var(--muted); }
      #${ROOT_ID} .hub-kpi.accent strong { color: var(--accent); }

      #${ROOT_ID} .hub-seg {
        display: flex;
        background: var(--surface-2);
        border-radius: 11px;
        padding: 3px;
        gap: 3px;
      }
      #${ROOT_ID} .hub-seg button {
        flex: 1;
        border: 0;
        background: transparent;
        color: var(--muted);
        font-size: 12px;
        font-weight: 700;
        padding: 7px 6px;
        border-radius: 8px;
        cursor: pointer;
      }
      #${ROOT_ID} .hub-seg button.active {
        background: var(--surface);
        color: var(--accent);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.14);
      }

      #${ROOT_ID} .hub-section-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin: 12px 0 8px;
      }
      #${ROOT_ID} .hub-section-title {
        font-size: 12px;
        font-weight: 800;
        color: var(--muted);
        letter-spacing: 0.03em;
      }

      #${ROOT_ID} .hub-btn-sm {
        border: 1px solid var(--border);
        background: var(--surface);
        color: var(--text);
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      #${ROOT_ID} .hub-btn-sm.active {
        background: var(--accent-soft);
        border-color: var(--accent);
        color: var(--accent);
      }
      #${ROOT_ID} .hub-btn-sm.danger {
        background: var(--danger-soft);
        border-color: var(--danger);
        color: var(--danger);
      }

      #${ROOT_ID} .hub-item-row { display: flex; align-items: center; gap: 10px; }
      #${ROOT_ID} .hub-thumb {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: var(--surface-2);
        border: 1px solid var(--border);
        display: flex;
        align-items: center;
        justify-content: center;
        flex: none;
        overflow: hidden;
        font-weight: 800;
        color: var(--accent);
      }
      #${ROOT_ID} .hub-thumb img { width: 34px; height: 34px; object-fit: contain; image-rendering: pixelated; }
      #${ROOT_ID} .hub-item-info { flex: 1; min-width: 0; }
      #${ROOT_ID} .hub-item-name {
        font-weight: 800;
        font-size: 13.5px;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
      }
      #${ROOT_ID} .hub-item-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
      #${ROOT_ID} .hub-item-count { text-align: right; flex: none; font-size: 11px; color: var(--muted); }
      #${ROOT_ID} .hub-item-count strong { font-size: 15px; color: var(--text); }

      #${ROOT_ID} .hub-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      #${ROOT_ID} .hub-chip {
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      #${ROOT_ID} .hub-chip.active {
        background: var(--accent);
        border-color: var(--accent);
        color: var(--accent-text);
      }
      #${ROOT_ID} .hub-tag {
        font-size: 10px;
        font-weight: 800;
        padding: 2px 7px;
        border-radius: 99px;
        background: var(--surface-2);
        color: var(--muted);
      }
      #${ROOT_ID} .hub-tag.exact { background: var(--success-soft); color: var(--success); }
      #${ROOT_ID} .hub-tag.near { background: var(--warn-soft); color: var(--warn); }
      #${ROOT_ID} .hub-tag.none { background: var(--danger-soft); color: var(--danger); }
      #${ROOT_ID} .hub-tag.float {
        background: linear-gradient(135deg, var(--accent), var(--accent-2));
        color: var(--accent-text);
      }

      #${ROOT_ID} .hub-float-grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 5px;
        margin-top: 8px;
      }
      #${ROOT_ID} .hub-float-btn {
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        border-radius: 10px;
        padding: 6px 2px;
        text-align: center;
        cursor: pointer;
      }
      #${ROOT_ID} .hub-float-btn strong { display: block; font-size: 13px; }
      #${ROOT_ID} .hub-float-btn span { font-size: 10px; color: var(--muted); }
      #${ROOT_ID} .hub-float-btn.active {
        background: var(--accent-soft);
        border-color: var(--accent);
        color: var(--accent);
      }
      #${ROOT_ID} .hub-float-btn.active span { color: var(--accent); }

      #${ROOT_ID} .hub-group-head {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        border-radius: 11px;
        padding: 8px 12px;
        margin: 10px 0 6px;
        font-size: 12.5px;
        font-weight: 800;
        cursor: pointer;
      }

      #${ROOT_ID} .hub-detail-list {
        margin-top: 8px;
        padding-top: 6px;
        border-top: 1px dashed var(--border);
      }
      #${ROOT_ID} .hub-detail-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 0;
        border-bottom: 1px solid var(--border);
        font-size: 11.5px;
      }
      #${ROOT_ID} .hub-detail-row:last-child { border-bottom: 0; }

      #${ROOT_ID} .hub-metrics {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
        margin: 8px 0;
      }
      #${ROOT_ID} .hub-metric {
        background: var(--surface-2);
        border-radius: 9px;
        padding: 5px 4px;
        text-align: center;
        font-size: 11px;
      }
      #${ROOT_ID} .hub-metric b { display: block; font-size: 10.5px; color: var(--muted); }
      #${ROOT_ID} .hub-metric.hot { background: var(--danger-soft); color: var(--danger); }
      #${ROOT_ID} .hub-metric.mid { background: var(--warn-soft); color: var(--warn); }
      #${ROOT_ID} .hub-metric.good { background: var(--success-soft); color: var(--success); }

      #${ROOT_ID} .hub-price-bar {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px solid var(--border);
      }
      #${ROOT_ID} .hub-price-main { font-size: 17px; font-weight: 900; color: var(--accent); }
      #${ROOT_ID} .hub-diff-up { color: var(--success); font-weight: 700; }

      #${ROOT_ID} .hub-list-box {
        margin-top: 8px;
        padding: 9px;
        border-radius: 10px;
        background: var(--surface-2);
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      #${ROOT_ID} .hub-stepper-row {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
      }
      #${ROOT_ID} .hub-stepper-row input {
        width: 96px;
        background: var(--surface);
        border: 1px solid var(--border);
        color: var(--text);
        border-radius: 8px;
        padding: 4px 8px;
        font-size: 12.5px;
        font-weight: 700;
        text-align: right;
      }
      #${ROOT_ID} .hub-check-btn {
        width: 24px;
        height: 24px;
        border-radius: 7px;
        border: 1.5px solid var(--border);
        background: var(--surface-2);
        color: transparent;
        font-weight: 900;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex: none;
      }
      #${ROOT_ID} .hub-check-btn.active {
        background: var(--accent);
        border-color: var(--accent);
        color: var(--accent-text);
      }

      #${ROOT_ID} .hub-footer {
        flex: none;
        padding: 10px 14px 12px;
        border-top: 1px solid var(--border);
        background: var(--bg);
      }
      #${ROOT_ID} .hub-progress-track {
        height: 4px;
        border-radius: 99px;
        background: var(--surface-2);
        overflow: hidden;
        margin-bottom: 6px;
      }
      #${ROOT_ID} .hub-progress-fill {
        height: 100%;
        width: 0;
        background: linear-gradient(90deg, var(--accent), var(--accent-2));
        transition: width .25s;
      }
      #${ROOT_ID} .hub-status {
        font-size: 11px;
        color: var(--muted);
        margin-bottom: 8px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #${ROOT_ID} .hub-cta-row { display: flex; gap: 8px; }
      #${ROOT_ID} .hub-cta-main {
        flex: 1;
        border: 0;
        border-radius: 12px;
        padding: 10px 14px;
        background: linear-gradient(135deg, var(--accent), var(--accent-2));
        color: var(--accent-text);
        font-weight: 800;
        font-size: 13.5px;
        cursor: pointer;
      }
      #${ROOT_ID} .hub-cta-main:disabled { opacity: 0.55; cursor: not-allowed; }
      #${ROOT_ID} .hub-cta-stop {
        border: 1px solid var(--danger);
        background: var(--danger-soft);
        color: var(--danger);
        border-radius: 12px;
        padding: 10px 14px;
        font-weight: 800;
        font-size: 13px;
        cursor: pointer;
      }
      #${ROOT_ID} .hub-cta-stop:disabled { opacity: 0.35; cursor: not-allowed; }

      #${ROOT_ID} .hub-drawer {
        position: absolute;
        inset: 0;
        background: var(--bg);
        z-index: 10;
        display: none;
        flex-direction: column;
        padding: 12px 14px;
        overflow-y: auto;
      }
      #${ROOT_ID} .hub-drawer.open { display: flex; }
      #${ROOT_ID} .hub-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 0;
        border-bottom: 1px solid var(--border);
      }
      #${ROOT_ID} .hub-setting-row:last-child { border-bottom: 0; }
      #${ROOT_ID} .hub-select {
        background: var(--surface-2);
        border: 1px solid var(--border);
        color: var(--text);
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 12px;
        font-weight: 700;
      }
      #${ROOT_ID} .hub-log-pre {
        flex: 1;
        min-height: 220px;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 10px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        line-height: 1.5;
        color: var(--text);
        overflow-y: auto;
        white-space: pre-wrap;
        word-break: break-word;
        margin: 8px 0 0;
      }
      #${ROOT_ID} .hub-empty {
        text-align: center;
        padding: 36px 18px;
        color: var(--muted);
      }
      #${ROOT_ID} .hub-empty strong { display: block; font-size: 15px; color: var(--text); margin-bottom: 6px; }
    `;
  }

  function makeThumb(name, icon) {
    const box = document.createElement('div');
    box.className = 'hub-thumb';
    const fallback = () => { box.textContent = (name || '?').charAt(0); };
    if (!icon) { fallback(); return box; }
    const img = document.createElement('img');
    img.alt = name || '';
    img.loading = 'lazy';
    img.addEventListener('error', fallback);
    try { img.src = new URL(icon, window.location.href).href; } catch (_) { img.src = icon; }
    box.appendChild(img);
    return box;
  }

  function buildUI() {
    if (document.getElementById(ROOT_ID)) {
      rootEl = document.getElementById(ROOT_ID);
      return;
    }
    rootEl = document.createElement('div');
    rootEl.id = ROOT_ID;
    rootEl.dataset.theme = settings.theme;
    rootEl.dataset.collapse = settings.collapseStyle;
    if (settings.minimized) rootEl.classList.add('is-min');

    rootEl.innerHTML = `
      <style>${buildStyles()}</style>
      <div class="hub-orb" title="展開小幫手">小幫手</div>
      <div class="hub-pill" title="展開小幫手">
        <span class="hub-brand" style="min-width:38px;height:24px;padding:0 5px;font-size:10px;border-radius:7px">小幫手</span>
        <span class="hub-pill-status" style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">小幫手</span>
      </div>
      <div class="hub-shell">
        <div class="hub-header">
          <div class="hub-brand">小幫手</div>
          <div class="hub-title-wrap">
            <div class="hub-title">小幫手 <span class="hub-ver">v${VERSION}</span></div>
            <div class="hub-char">尚未同步角色</div>
          </div>
          <button type="button" class="hub-icon-btn" data-act="logs" title="診斷與日誌">⌘</button>
          <button type="button" class="hub-icon-btn" data-act="settings" title="偏好設定">⚙</button>
          <button type="button" class="hub-icon-btn" data-act="minimize" title="縮小介面">—</button>
        </div>

        <div class="hub-update-bar"></div>
        <div class="hub-module-bar"></div>
        <div class="hub-nav"></div>

        <div class="hub-body">
          <div data-view="scan"></div>
          <div data-view="equipment" style="display:none"></div>
          <div data-view="consumable" style="display:none"></div>
          <div data-view="result" style="display:none"></div>
          <div data-view="stall" style="display:none"></div>
          <div data-view="ex_dash" style="display:none"></div>
          <div data-view="ex_analysis" style="display:none"></div>
          <div data-view="ex_degen" style="display:none"></div>
          <div data-view="ex_history" style="display:none"></div>
          <div data-view="boss_dash" style="display:none"></div>
          <div data-view="boss_log" style="display:none"></div>
          <div data-view="quiz_live" style="display:none"></div>
          <div data-view="quiz_bank" style="display:none"></div>

          <div class="hub-drawer" data-drawer="settings"></div>
          <div class="hub-drawer" data-drawer="logs">
            <div class="hub-section-bar" style="margin-top:0">
              <span class="hub-section-title">執行日誌與系統診斷</span>
              <div style="display:flex;gap:6px">
                <button type="button" class="hub-btn-sm" data-log-act="diag">執行診斷</button>
                <button type="button" class="hub-btn-sm" data-log-act="copy">複製</button>
                <button type="button" class="hub-btn-sm" data-log-act="clear">清空</button>
                <button type="button" class="hub-btn-sm active" data-log-act="close">返回</button>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
              <button type="button" class="hub-btn-sm active" data-log-act="probe-mpb">探測隊伍／地圖</button>
              <button type="button" class="hub-btn-sm" data-log-act="probe-boss-api">試查 Boss JSON</button>
              <button type="button" class="hub-btn-sm" data-log-act="clear-net">清 API 紀錄</button>
            </div>
            <pre class="hub-log-pre"></pre>
          </div>
        </div>

        <div class="hub-footer">
          <div class="hub-progress-track"><div class="hub-progress-fill"></div></div>
          <div class="hub-status">就緒</div>
          <div class="hub-cta-row">
            <button type="button" class="hub-cta-main">掃描背包</button>
            <button type="button" class="hub-cta-stop" disabled>停止</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(rootEl);

    dom.orb = rootEl.querySelector('.hub-orb');
    dom.pill = rootEl.querySelector('.hub-pill');
    dom.pillStatus = rootEl.querySelector('.hub-pill-status');
    dom.charEl = rootEl.querySelector('.hub-char');
    dom.verEl = rootEl.querySelector('.hub-ver');
    dom.settingsBtn = rootEl.querySelector('[data-act="settings"]');
    dom.updateBar = rootEl.querySelector('.hub-update-bar');
    dom.moduleBar = rootEl.querySelector('.hub-module-bar');
    dom.nav = rootEl.querySelector('.hub-nav');
    dom.body = rootEl.querySelector('.hub-body');
    dom.views = {
      scan: rootEl.querySelector('[data-view="scan"]'),
      equipment: rootEl.querySelector('[data-view="equipment"]'),
      consumable: rootEl.querySelector('[data-view="consumable"]'),
      result: rootEl.querySelector('[data-view="result"]'),
      stall: rootEl.querySelector('[data-view="stall"]'),
      ex_dash: rootEl.querySelector('[data-view="ex_dash"]'),
      ex_analysis: rootEl.querySelector('[data-view="ex_analysis"]'),
      ex_degen: rootEl.querySelector('[data-view="ex_degen"]'),
      ex_history: rootEl.querySelector('[data-view="ex_history"]'),
      boss_dash: rootEl.querySelector('[data-view="boss_dash"]'),
      boss_log: rootEl.querySelector('[data-view="boss_log"]'),
      quiz_live: rootEl.querySelector('[data-view="quiz_live"]'),
      quiz_bank: rootEl.querySelector('[data-view="quiz_bank"]')
    };
    dom.settingsDrawer = rootEl.querySelector('[data-drawer="settings"]');
    dom.logsDrawer = rootEl.querySelector('[data-drawer="logs"]');
    dom.logPre = rootEl.querySelector('.hub-log-pre');
    dom.progressFill = rootEl.querySelector('.hub-progress-fill');
    dom.statusText = rootEl.querySelector('.hub-status');
    dom.mainBtn = rootEl.querySelector('.hub-cta-main');
    dom.stopBtn = rootEl.querySelector('.hub-cta-stop');

    bindShellEvents();
    initDraggableOrb();
    renderAll();
  }

  function bindShellEvents() {
    rootEl.querySelector('[data-act="minimize"]').addEventListener('click', () => {
      settings.minimized = true;
      saveSettings();
      rootEl.classList.add('is-min');
    });

    dom.pill.addEventListener('click', () => {
      settings.minimized = false;
      saveSettings();
      rootEl.classList.remove('is-min');
      maybeBackgroundCheckUpdate('pill-expand');
      if (settings.activeModule === 'exchange') maybeAutoEnterExchange('expand');
    });

    rootEl.querySelector('[data-act="settings"]').addEventListener('click', () => toggleDrawer('settings'));
    rootEl.querySelector('[data-act="logs"]').addEventListener('click', () => toggleDrawer('logs'));

    rootEl.querySelector('[data-log-act="diag"]').addEventListener('click', diagnoseBackpack);
    rootEl.querySelector('[data-log-act="probe-mpb"]').addEventListener('click', diagnoseMapPartyDom);
    rootEl.querySelector('[data-log-act="probe-boss-api"]').addEventListener('click', probeBossRespawnsApi);
    rootEl.querySelector('[data-log-act="clear-net"]').addEventListener('click', () => {
      if (state.probe) state.probe.apiLog = [];
      addLog('已清空隊伍／地圖／Boss API 側錄紀錄。');
    });
    rootEl.querySelector('[data-log-act="copy"]').addEventListener('click', copyLogs);
    rootEl.querySelector('[data-log-act="clear"]').addEventListener('click', () => {
      state.logs = [];
      dom.logPre.textContent = '';
    });
    rootEl.querySelector('[data-log-act="close"]').addEventListener('click', () => toggleDrawer(null));

    dom.mainBtn.addEventListener('click', handlePrimaryAction);
    dom.stopBtn.addEventListener('click', () => {
      if (settings.activeModule === 'boss' && state.boss.running) {
        stopBossPatrol();
        return;
      }
      if (settings.activeModule === 'exchange' && state.ex.running) {
        stopExBot();
        return;
      }
      state.stop = true;
      setStatus('正在停止目前作業…');
      addLog('收到使用者停止指令。');
    });
  }

  function initDraggableOrb() {
    const orb = dom.orb;
    if (settings.orbPos) {
      orb.style.left = `${Math.min(window.innerWidth - 64, Math.max(8, settings.orbPos.x))}px`;
      orb.style.top = `${Math.min(window.innerHeight - 64, Math.max(8, settings.orbPos.y))}px`;
      orb.style.right = 'auto';
      orb.style.bottom = 'auto';
    }

    let dragging = false;
    let moved = false;
    let startX = 0, startY = 0, origX = 0, origY = 0;

    orb.addEventListener('pointerdown', e => {
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = orb.getBoundingClientRect();
      origX = rect.left;
      origY = rect.top;
      orb.setPointerCapture?.(e.pointerId);
    });

    orb.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 6) moved = true;
      if (!moved) return;
      const nx = Math.min(window.innerWidth - 60, Math.max(6, origX + dx));
      const ny = Math.min(window.innerHeight - 60, Math.max(6, origY + dy));
      orb.style.left = `${nx}px`;
      orb.style.top = `${ny}px`;
      orb.style.right = 'auto';
      orb.style.bottom = 'auto';
    });

    orb.addEventListener('pointerup', e => {
      if (!dragging) return;
      dragging = false;
      orb.releasePointerCapture?.(e.pointerId);
      if (moved) {
        const rect = orb.getBoundingClientRect();
        settings.orbPos = { x: Math.round(rect.left), y: Math.round(rect.top) };
        saveSettings();
      } else {
        settings.minimized = false;
        saveSettings();
        rootEl.classList.remove('is-min');
        maybeBackgroundCheckUpdate('orb-expand');
        if (settings.activeModule === 'exchange') maybeAutoEnterExchange('expand');
      }
    });
  }

  function toggleDrawer(name) {
    state.drawer = state.drawer === name ? null : name;
    dom.settingsDrawer.classList.toggle('open', state.drawer === 'settings');
    dom.logsDrawer.classList.toggle('open', state.drawer === 'logs');
    rootEl.querySelector('[data-act="settings"]').classList.toggle('active', state.drawer === 'settings');
    rootEl.querySelector('[data-act="logs"]').classList.toggle('active', state.drawer === 'logs');
    if (state.drawer === 'settings') renderSettingsDrawer();
    if (state.drawer === 'logs') {
      dom.logPre.textContent = state.logs.join('\n');
      dom.logPre.scrollTop = dom.logPre.scrollHeight;
    }
  }

  function switchModule(mod) {
    settings.activeModule = mod;
    saveSettings();
    if (state.drawer) toggleDrawer(null);
    if (mod === 'exchange') {
      readExchangeSnapshot();
      showPage(settings.exPage || 'ex_dash');
      renderExchangeViews();
      maybeAutoEnterExchange('switch');
    } else if (mod === 'boss') {
      showPage(settings.bossPage || 'boss_dash');
      renderBossDash();
      renderBossLog();
      const bossStale = !state.boss.bossList.length || (Date.now() - (state.boss.syncedAt || 0) > 15000);
      if (bossStale && !state.boss.loading && !state.boss.running && !state.boss.busy) refreshBossStatus(true);
    } else if (mod === 'quiz') {
      showPage(settings.quizPage || 'quiz_live');
      processKnowledgeDomTick();
      renderQuizLive();
      renderQuizBank();
      if (settings.quiz?.autoSyncOnEnter && getQuizRelayUrl()) {
        syncQuizCloudBank({ silent: true, minGapMs: 60000 });
      }
    } else {
      const target = PAGE_ORDER.includes(state.page) ? state.page : 'scan';
      showPage(target);
    }
    renderModuleBar();
  }

  function renderModuleBar() {
    if (!dom.moduleBar) return;
    const isMarket = settings.activeModule === 'market';
    const isEx = settings.activeModule === 'exchange';
    const isBoss = settings.activeModule === 'boss';
    const isQuiz = settings.activeModule === 'quiz';
    const quizBusy = state.quiz.aiLoading || state.quiz.uploading || state.quiz.syncing;
    dom.moduleBar.innerHTML = `
      <button type="button" class="hub-mod-btn${isMarket ? ' active' : ''}" data-mod="market">
        比價${state.running ? '<span class="hub-live-dot"></span>' : ''}
      </button>
      <button type="button" class="hub-mod-btn${isEx ? ' active' : ''}" data-mod="exchange">
        交易${state.ex.running ? '<span class="hub-live-dot"></span>' : ''}
      </button>
      <button type="button" class="hub-mod-btn${isBoss ? ' active' : ''}" data-mod="boss">
        打王${state.boss.running ? '<span class="hub-live-dot"></span>' : ''}
      </button>
      <button type="button" class="hub-mod-btn${isQuiz ? ' active' : ''}" data-mod="quiz">
        知識王${quizBusy ? '<span class="hub-live-dot"></span>' : ''}
      </button>
    `;
    dom.moduleBar.querySelectorAll('[data-mod]').forEach(btn => {
      btn.addEventListener('click', () => switchModule(btn.dataset.mod));
    });
  }

  function showPage(page) {
    if (EX_PAGE_ORDER.includes(page)) {
      settings.exPage = page;
      saveSettings();
    } else if (BOSS_PAGE_ORDER.includes(page)) {
      settings.bossPage = page;
      saveSettings();
    } else if (QUIZ_PAGE_ORDER.includes(page)) {
      settings.quizPage = page;
      saveSettings();
    }
    state.page = page;
    if (state.drawer) toggleDrawer(null);
    Object.keys(dom.views).forEach(k => {
      dom.views[k].style.display = k === page ? '' : 'none';
    });
    dom.body.scrollTop = 0;
    renderNav();
    updateFooterUI();
  }

  function handlePrimaryAction() {
    if (settings.activeModule === 'quiz') {
      const qz = state.quiz;
      if (qz.inQuizRound && !qz.answeredOnScreen && qz.currentQuestion) {
        if ((settings.ex.geminiApiKey || '').trim()) {
          runQuizAiSearch({ silent: false });
        } else {
          openGoogleSearchForQuiz();
        }
        return;
      }
      if (!qz.onKnowledgePage) {
        enterKnowledgePage();
        return;
      }
      if (qz.pendingQueue.length && getQuizRelayUrl()) {
        uploadQuizPending({ silent: false });
        return;
      }
      syncQuizCloudBank({ silent: false });
      return;
    }
    if (settings.activeModule === 'boss') {
      if (state.boss.running || state.boss.busy) return;
      startBossPatrol();
      return;
    }
    if (settings.activeModule === 'exchange') {
      if (state.page === 'ex_analysis' && !state.ex.running) {
        runExchangeAnalysis(true);
        return;
      }
      if (state.page === 'ex_degen' && !state.ex.running) {
        runDegenAnalysis();
        return;
      }
      if (state.ex.running) return;
      startExBot();
      return;
    }
    if (state.running) return;
    if (state.page === 'stall') { refreshStall(); return; }
    if (state.page === 'result' && state.pending) {
      if (selectedListRows().length) { confirmAndList(); return; }
      showPage('scan');
      setStatus('已返回掃描頁，可重新同步最新背包');
      return;
    }
    if (state.page === 'equipment' && state.pending && settings.scanType === 'both') {
      showPage('consumable');
      return;
    }
    if ((state.page === 'equipment' || state.page === 'consumable') && state.pending) {
      runCompare();
      return;
    }
    runScan();
  }

  function renderNav() {
    if (!dom.nav) return;
    dom.nav.innerHTML = '';

    if (settings.activeModule === 'quiz') {
      QUIZ_PAGE_ORDER.forEach(p => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hub-tab${state.page === p ? ' active' : ''}`;
        let badge = '';
        if (p === 'quiz_live' && state.quiz.pendingQueue.length) badge = `<span class="hub-tab-badge">待傳${state.quiz.pendingQueue.length}</span>`;
        if (p === 'quiz_bank') {
          const total = new Set([...Object.keys(state.quiz.localBank || {}), ...Object.keys(state.quiz.cloudBank || {})]).size;
          if (total) badge = `<span class="hub-tab-badge">${total}</span>`;
        }
        btn.innerHTML = `${QUIZ_PAGE_META[p].label}${badge}`;
        btn.addEventListener('click', () => {
          showPage(p);
          if (p === 'quiz_live') renderQuizLive();
          else renderQuizBank();
        });
        dom.nav.appendChild(btn);
      });
      return;
    }

    if (settings.activeModule === 'boss') {
      BOSS_PAGE_ORDER.forEach(p => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hub-tab${state.page === p ? ' active' : ''}`;
        let badge = '';
        if (p === 'boss_dash' && settings.boss.selectedMobs.length) badge = `<span class="hub-tab-badge">${settings.boss.selectedMobs.length}</span>`;
        if (p === 'boss_log' && state.boss.history.length) badge = `<span class="hub-tab-badge">${state.boss.history.length}</span>`;
        btn.innerHTML = `${BOSS_PAGE_META[p].label}${badge}`;
        btn.addEventListener('click', () => {
          showPage(p);
          if (p === 'boss_dash') renderBossDash();
          else renderBossLog();
        });
        dom.nav.appendChild(btn);
      });
      return;
    }

    if (settings.activeModule === 'exchange') {
      EX_PAGE_ORDER.forEach(p => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hub-tab${state.page === p ? ' active' : ''}`;
        let badge = '';
        if (p === 'ex_dash' && (getActivePosition() || state.ex.realPosCount > 0)) badge = `<span class="hub-tab-badge">持倉</span>`;
        if (p === 'ex_analysis' && (settings.ex.geminiApiKey || '').trim()) badge = `<span class="hub-tab-badge">A+B</span>`;
        if (p === 'ex_degen') badge = `<span class="hub-tab-badge" style="background:var(--danger-soft);color:var(--danger)">50-100x</span>`;
        if (p === 'ex_history' && state.ex.history.length) badge = `<span class="hub-tab-badge">${state.ex.history.length}</span>`;
        btn.innerHTML = `${EX_PAGE_META[p].label}${badge}`;
        btn.addEventListener('click', () => {
          showPage(p);
          renderExchangeViews();
        });
        dom.nav.appendChild(btn);
      });
      return;
    }

    const visible = PAGE_ORDER.filter(p => {
      if (p === 'equipment') return settings.scanType !== 'consumable';
      if (p === 'consumable') return settings.scanType !== 'equipment';
      return true;
    });
    const equipMatch = state.pending ? floatDistribution().matched : 0;
    const consumeSel = state.pending ? selectedConsumables().length : 0;

    visible.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hub-tab${state.page === p ? ' active' : ''}`;
      let badge = '';
      if (p === 'equipment' && equipMatch) badge = `<span class="hub-tab-badge">${equipMatch}</span>`;
      if (p === 'consumable' && consumeSel) badge = `<span class="hub-tab-badge">${consumeSel}</span>`;
      if (p === 'result' && state.results.length) badge = `<span class="hub-tab-badge">${state.results.length}</span>`;
      btn.innerHTML = `${PAGE_META[p].label}${badge}`;
      btn.addEventListener('click', () => {
        showPage(p);
        if ((p === 'stall' || p === 'result') && !state.stall && !state.running) refreshStall(p === 'result');
      });
      dom.nav.appendChild(btn);
    });
  }

  function updateFooterUI() {
    if (!dom.mainBtn) return;
    dom.orb?.classList.toggle('running', state.running || state.ex.running || state.boss.running);
    if (dom.charEl) {
      dom.charEl.textContent = state.characterName ? `角色：${state.characterName}` : '尚未同步角色';
    }

    if (settings.activeModule === 'quiz') {
      const qz = state.quiz;
      dom.stopBtn.disabled = true;
      dom.mainBtn.disabled = qz.aiLoading || qz.uploading || qz.syncing || qz.entering;
      if (qz.aiLoading) dom.mainBtn.textContent = 'AI 聯網搜尋解答中…';
      else if (qz.uploading) dom.mainBtn.textContent = '上傳題庫至試算表中…';
      else if (qz.syncing) dom.mainBtn.textContent = '同步雲端題庫中…';
      else if (qz.inQuizRound && !qz.answeredOnScreen && qz.currentQuestion) {
        dom.mainBtn.textContent = (settings.ex.geminiApiKey || '').trim() ? 'AI 聯網查這題' : '開 Google 搜尋這題';
      } else if (!qz.onKnowledgePage) {
        dom.mainBtn.textContent = '前往知識王';
      } else if (qz.pendingQueue.length && getQuizRelayUrl()) {
        dom.mainBtn.textContent = `上傳待同步題庫（${qz.pendingQueue.length} 題）`;
      } else {
        dom.mainBtn.textContent = getQuizRelayUrl() ? '同步雲端題庫' : '前往題庫設定';
      }
      return;
    }

    if (settings.activeModule === 'boss') {
      dom.mainBtn.disabled = state.boss.running || state.boss.busy;
      dom.stopBtn.disabled = !state.boss.running;
      if (state.boss.running) {
        dom.mainBtn.textContent = settings.boss.patrolMode === 'loop' ? '常駐巡邏打王中…' : '巡邏打王執行中…';
      } else {
        const selN = (settings.boss.selectedMobs || []).length;
        dom.mainBtn.textContent = selN ? `開始巡邏打 Boss（已選 ${selN} 隻）` : '開始巡邏打 Boss（請先勾選）';
      }
      return;
    }

    if (settings.activeModule === 'exchange') {
      if (state.page === 'ex_analysis' && !state.ex.running) {
        const busyAn = state.ex.analysis.loading || state.ex.analysis.aiLoading;
        const hasKey = !!(settings.ex.geminiApiKey || '').trim();
        dom.mainBtn.disabled = busyAn;
        dom.stopBtn.disabled = true;
        dom.mainBtn.textContent = state.ex.analysis.loading
          ? '正在分析三幣行情…'
          : state.ex.analysis.aiLoading
            ? 'AI 綜合研判中…'
            : (hasKey && settings.ex.autoRunAi) ? '一鍵執行 A+B 綜合分析' : '一鍵分析三幣買賣建議';
        return;
      }
      if (state.page === 'ex_degen' && !state.ex.running) {
        const busyDg = state.ex.degen.loading || state.ex.degen.aiLoading;
        dom.mainBtn.disabled = busyDg;
        dom.stopBtn.disabled = true;
        dom.mainBtn.textContent = state.ex.degen.loading
          ? '正在掃描 5m/15m 爆量標的…'
          : '🎲 立即分析賭狗最佳標的';
        return;
      }
      dom.mainBtn.disabled = state.ex.running;
      dom.stopBtn.disabled = !state.ex.running;
      if (state.ex.running) {
        dom.mainBtn.textContent = settings.ex.dryRun ? '模擬自動交易中…' : '實盤自動交易中…';
      } else {
        dom.mainBtn.textContent = settings.ex.dryRun ? '開始自動交易（模擬演練）' : '開始自動交易（實盤執行）';
      }
      return;
    }

    dom.mainBtn.disabled = state.running;
    dom.stopBtn.disabled = !state.running;
    if (state.running) {
      dom.mainBtn.textContent = '作業執行中…';
      return;
    }
    if (state.page === 'equipment' && state.pending && settings.scanType === 'both') {
      dom.mainBtn.textContent = '下一步：選取消耗品 →';
    } else if ((state.page === 'equipment' || state.page === 'consumable') && state.pending) {
      const eq = settings.scanType !== 'consumable' ? floatDistribution().matched : 0;
      const co = settings.scanType !== 'equipment' ? selectedConsumables().length : 0;
      const parts = [];
      if (settings.scanType !== 'consumable') parts.push(`${eq} 裝備`);
      if (settings.scanType !== 'equipment') parts.push(`${co} 消耗`);
      dom.mainBtn.textContent = `開始比價（${parts.join('＋')}）`;
    } else if (state.page === 'result' && state.pending) {
      const sel = selectedListRows().length;
      if (sel) {
        const selSlots = selectedListSlots();
        const st = getStallSlotStats();
        if (st.known && selSlots > st.free) {
          dom.mainBtn.textContent = `⚠️ 超過攤位上限（${selSlots} / 剩 ${st.free} 格）`;
        } else if (st.known) {
          dom.mainBtn.textContent = `確認上架（${sel} 項・${selSlots} / 剩 ${st.free} 格）`;
        } else {
          dom.mainBtn.textContent = `確認上架勾選物品（${sel} 項・${selSlots} 格）`;
        }
      } else {
        dom.mainBtn.textContent = '返回重新掃描';
      }
    } else if (state.page === 'stall') {
      dom.mainBtn.textContent = '重新整理我的攤位';
    } else {
      dom.mainBtn.textContent = '掃描背包';
    }
  }

  function renderScanView() {
    const el = dom.views.scan;
    const eqCount = state.pending ? state.pending.items.length : '—';
    const coCount = state.pending ? state.pending.consumables.length : '—';
    const resCount = state.results.length || '—';

    el.innerHTML = `
      <div class="hub-kpi-grid">
        <div class="hub-kpi"><strong>${eqCount}</strong><span>背包裝備</span></div>
        <div class="hub-kpi"><strong>${coCount}</strong><span>消耗品種類</span></div>
        <div class="hub-kpi accent"><strong>${resCount}</strong><span>比價結果</span></div>
      </div>

      <div class="hub-card">
        <div class="hub-section-title" style="margin-bottom:8px">掃描範圍</div>
        <div class="hub-seg" data-scan-seg>
          <button type="button" data-val="both" class="${settings.scanType === 'both' ? 'active' : ''}">裝備＋消耗</button>
          <button type="button" data-val="equipment" class="${settings.scanType === 'equipment' ? 'active' : ''}">僅掃裝備</button>
          <button type="button" data-val="consumable" class="${settings.scanType === 'consumable' ? 'active' : ''}">僅掃消耗</button>
        </div>
      </div>

      <div class="hub-card">
        <div class="hub-section-title" style="margin-bottom:6px">目前狀態</div>
        <div style="font-size:12px;color:var(--text)">${escapeHtml(state.scanSummaryText)}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:8px">
          固定安全規則：僅讀取背包（不含已穿戴）、市場比價固定楓幣、所選屬性不低於且可升級次數（剩餘卷軸／剩格數）完全相等。所有上架動作均需手動二次確認。
        </div>
      </div>

      <div class="hub-card">
        <div class="hub-section-title" style="margin-bottom:6px">快速偏好</div>
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
          <span style="color:var(--muted)">查詢節奏</span>
          <strong>${settings.querySpeed === 'normal' ? '擬人正常' : settings.querySpeed === 'fast' ? '快速（40%）' : settings.querySpeed === 'smooth' ? '流暢（0.8～1.5秒）' : '無等待'}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
          <span style="color:var(--muted)">翻頁上限／降階次數</span>
          <strong>最多 ${settings.maxPages} 頁 ／ 降階 ${settings.lowerSteps}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
          <span style="color:var(--muted)">武器浮動篩選</span>
          <strong>${escapeHtml(weaponFloatsText())}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:12px">
          <span style="color:var(--muted)">上架定價策略</span>
          <strong>${settings.autoUndercutOne ? '最低價自動 -1 楓幣' : '依市場時價'}</strong>
        </div>
      </div>
    `;

    el.querySelectorAll('[data-scan-seg] button').forEach(btn => {
      btn.addEventListener('click', () => {
        settings.scanType = btn.dataset.val;
        saveSettings();
        renderScanView();
        renderNav();
        updateFooterUI();
      });
    });
  }

  function renderEquipmentView() {
    const el = dom.views.equipment;
    el.innerHTML = '';
    const pending = state.pending;
    if (!pending || !pending.kinds.length) {
      el.innerHTML = `<div class="hub-empty"><strong>尚未掃描背包</strong>點擊下方「掃描背包」讀取裝備清單。</div>`;
      return;
    }

    const wKinds = pending.kinds.filter(k => k.category === 'weapon');
    const aKinds = pending.kinds.filter(k => k.category !== 'weapon');
    const wSel = wKinds.filter(k => kindIncluded(k) && (kindFloatInfo(k).matched > 0 || kindFloatInfo(k).forced > 0)).length;
    const aSel = aKinds.filter(k => kindIncluded(k) && kindFloatInfo(k).matched > 0).length;

    const subSeg = document.createElement('div');
    subSeg.className = 'hub-seg';
    subSeg.style.marginBottom = '10px';
    subSeg.innerHTML = `
      <button type="button" class="${settings.equipSubTab === 'weapon' ? 'active' : ''}" data-sub="weapon">武器（${wSel}/${wKinds.length} 種）</button>
      <button type="button" class="${settings.equipSubTab === 'armor' ? 'active' : ''}" data-sub="armor">防具／其他（${aSel}/${aKinds.length} 種）</button>
    `;
    subSeg.querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => {
        settings.equipSubTab = b.dataset.sub;
        saveSettings();
        renderEquipmentView();
      });
    });
    el.appendChild(subSeg);

    if (settings.equipSubTab === 'weapon') {
      const dist = floatDistribution('weapon');
      const floatCard = document.createElement('div');
      floatCard.className = 'hub-card';
      floatCard.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span class="hub-section-title">武器浮動過濾</span>
          <span style="font-size:11px;color:var(--accent);font-weight:700">${escapeHtml(weaponFloatsText())}</span>
        </div>
        <div class="hub-float-grid"></div>
      `;
      const fGrid = floatCard.querySelector('.hub-float-grid');
      [0, 1, 2, 3, 4, 5].forEach(v => {
        const on = settings.weaponFloats.includes(v);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hub-float-btn${on ? ' active' : ''}`;
        btn.innerHTML = `<strong>${dist.buckets[String(v)] || 0}</strong><span>${floatValueText(v)}</span>`;
        btn.addEventListener('click', () => {
          toggleInList(settings.weaponFloats, v);
          settings.weaponFloats.sort((a, b) => a - b);
          autoSelectFloatKinds();
          saveSettings();
          renderEquipmentView();
          renderNav();
          updateFooterUI();
        });
        fGrid.appendChild(btn);
      });
      el.appendChild(floatCard);

      const unionAttrs = [];
      wKinds.forEach(k => k.attrNames.forEach(a => { if (!unionAttrs.includes(a)) unionAttrs.push(a); }));
      if (unionAttrs.length) {
        const batchCard = document.createElement('div');
        batchCard.className = 'hub-card';
        batchCard.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="hub-section-title">武器批次比對屬性</span>
            <button type="button" class="hub-btn-sm active" data-apply-batch>套用至全部武器</button>
          </div>
          <div class="hub-chips"></div>
        `;
        const chipsBox = batchCard.querySelector('.hub-chips');
        sortAttrNames(unionAttrs).forEach(attr => {
          const idx = settings.weaponBatchAttrs.indexOf(attr);
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `hub-chip${idx >= 0 ? ' active' : ''}`;
          chip.textContent = idx >= 0 ? `${idx + 1} ${attr}` : attr;
          chip.addEventListener('click', () => {
            toggleInList(settings.weaponBatchAttrs, attr);
            saveSettings();
            renderEquipmentView();
          });
          chipsBox.appendChild(chip);
        });
        batchCard.querySelector('[data-apply-batch]').addEventListener('click', () => {
          wKinds.forEach(k => {
            const avail = settings.weaponBatchAttrs.filter(a => k.attrNames.includes(a));
            settings.kindAttrs[k.name] = avail;
          });
          saveSettings();
          addLog(`已將批次屬性 [${settings.weaponBatchAttrs.join('、') || '無'}] 套用至所有武器。`);
          renderEquipmentView();
          renderNav();
          updateFooterUI();
        });
        el.appendChild(batchCard);
      }
    }

    const activeKinds = settings.equipSubTab === 'weapon' ? wKinds : aKinds;
    if (!activeKinds.length) {
      el.insertAdjacentHTML('beforeend', `<div class="hub-empty">此分類沒有裝備。</div>`);
      return;
    }

    const partKeys = Array.from(new Set(activeKinds.map(k => `part:${k.category}:${k.part}`)));
    const anyFolded = partKeys.some(pk => settings.folded[pk]);
    const allOn = activeKinds.every(k => settings.kindOn.includes(k.name));
    const toolbar = document.createElement('div');
    toolbar.className = 'hub-section-bar';
    toolbar.innerHTML = `
      <span class="hub-section-title">品項清單（共 ${activeKinds.length} 種）</span>
      <div style="display:flex;gap:6px">
        <button type="button" class="hub-btn-sm" data-tb="fold">${anyFolded ? '全部展開' : '全部摺疊'}</button>
        <button type="button" class="hub-btn-sm ${allOn ? 'active' : ''}" data-tb="all">${allOn ? '取消全選' : '一鍵全選'}</button>
      </div>
    `;
    toolbar.querySelector('[data-tb="fold"]').addEventListener('click', () => {
      partKeys.forEach(pk => { settings.folded[pk] = !anyFolded; });
      saveSettings();
      renderEquipmentView();
    });
    toolbar.querySelector('[data-tb="all"]').addEventListener('click', () => {
      if (allOn) {
        const names = new Set(activeKinds.map(k => k.name));
        settings.kindOn = settings.kindOn.filter(n => !names.has(n));
        settings.kindForce = settings.kindForce.filter(n => !names.has(n));
        activeKinds.forEach(setAllGroupOff);
      } else {
        activeKinds.forEach(k => {
          if (!settings.kindOn.includes(k.name)) settings.kindOn.push(k.name);
          clearGroupOff(k);
          if (k.category === 'weapon' && kindFloatInfo(k).matched === 0 && !settings.kindForce.includes(k.name)) {
            settings.kindForce.push(k.name);
          }
        });
      }
      saveSettings();
      renderEquipmentView();
      renderNav();
      updateFooterUI();
    });
    el.appendChild(toolbar);

    const categories = settings.equipSubTab === 'weapon' ? ['weapon'] : ['armor', 'other'];
    categories.forEach(category => {
      const catKinds = activeKinds.filter(k => k.category === category);
      if (!catKinds.length) return;
      const partOrder = category === 'weapon' ? MARKET_WEAPON_ORDER : category === 'armor' ? MARKET_ARMOR_ORDER : [];
      const parts = Array.from(new Set(catKinds.map(k => k.part))).sort((a, b) => {
        const ma = catKinds.some(k => k.part === a && kindFloatInfo(k).matchedAll > 0);
        const mb = catKinds.some(k => k.part === b && kindFloatInfo(k).matchedAll > 0);
        if (ma !== mb) return mb ? 1 : -1;
        const ia = partOrder.indexOf(a);
        const ib = partOrder.indexOf(b);
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      });

      parts.forEach(part => {
        const partKinds = catKinds.filter(k => k.part === part);
        const partKey = `part:${category}:${part}`;
        const partSelected = partKinds.filter(kindIncluded).length;

        const head = document.createElement('button');
        head.type = 'button';
        head.className = 'hub-group-head';
        head.innerHTML = `
          <span>${CATEGORY_LABELS[category]}・${escapeHtml(part)}（${partSelected}/${partKinds.length}）</span>
          <span style="margin-left:auto;display:flex;align-items:center;gap:8px">
            <span class="hub-btn-sm" data-part-all>${partSelected === partKinds.length ? '取消此類' : '全選此類'}</span>
            <span>${settings.folded[partKey] ? '▸' : '▾'}</span>
          </span>
        `;
        head.querySelector('[data-part-all]').addEventListener('click', ev => {
          ev.stopPropagation();
          if (partSelected === partKinds.length) {
            const names = new Set(partKinds.map(k => k.name));
            settings.kindOn = settings.kindOn.filter(n => !names.has(n));
            settings.kindForce = settings.kindForce.filter(n => !names.has(n));
            partKinds.forEach(setAllGroupOff);
          } else {
            partKinds.forEach(k => {
              if (!settings.kindOn.includes(k.name)) settings.kindOn.push(k.name);
              clearGroupOff(k);
              if (k.category === 'weapon' && kindFloatInfo(k).matched === 0 && !settings.kindForce.includes(k.name)) {
                settings.kindForce.push(k.name);
              }
            });
          }
          saveSettings();
          renderEquipmentView();
          renderNav();
          updateFooterUI();
        });
        head.addEventListener('click', () => {
          settings.folded[partKey] = !settings.folded[partKey];
          saveSettings();
          renderEquipmentView();
        });
        el.appendChild(head);
        if (settings.folded[partKey]) return;

        partKinds.sort((a, b) => {
          const la = a.reqLevel ?? -1;
          const lb = b.reqLevel ?? -1;
          if (category !== 'weapon') return lb !== la ? lb - la : a.name.localeCompare(b.name, 'zh-Hant');
          if (lb !== la && !settings.weaponFloats.length) return lb - la;
          const ia = kindFloatInfo(a);
          const ib = kindFloatInfo(b);
          if ((ib.matchedAll > 0) !== (ia.matchedAll > 0)) return ib.matchedAll > 0 ? 1 : -1;
          const fa = ia.maxFloat ?? -999;
          const fb = ib.maxFloat ?? -999;
          return fb !== fa ? fb - fa : a.name.localeCompare(b.name, 'zh-Hant');
        });

        partKinds.forEach(kind => el.appendChild(buildKindCard(kind, category)));
      });
    });
  }

  function buildKindCard(kind, category) {
    const forced = kindForced(kind);
    const fi = kindFloatInfo(kind);
    const selected = kindSelectedAttrs(kind);
    const included = kindIncluded(kind);
    const muted = !included || (fi.matched === 0 && !fi.forced);

    const card = document.createElement('div');
    card.className = `hub-card${muted ? ' muted-card' : ''}`;
    card.style.cursor = 'pointer';

    const row = document.createElement('div');
    row.className = 'hub-item-row';
    row.appendChild(makeThumb(kind.name, kind.icon));

    const info = document.createElement('div');
    info.className = 'hub-item-info';
    const subText = (kind.reqLevel != null ? `Lv.${kind.reqLevel}・` : '') +
      (!included ? '未選取（點擊卡片啟用）'
        : category === 'armor'
          ? (selected.length ? `比對 ${selected.join('、')}（可升級次數相等）` : '同名＋可升級次數相等最低價')
          : `${fi.maxFloat != null ? `最高浮動 ${floatValueText(fi.maxFloat)}` : '浮動未知'}${forced ? '・全部例外' : muted ? '・無符合浮動' : ''}`);
    info.innerHTML = `
      <div class="hub-item-name">${escapeHtml(kind.name)}</div>
      <div class="hub-item-sub">${escapeHtml(subText)}</div>
    `;
    row.appendChild(info);

    const cnt = document.createElement('div');
    cnt.className = 'hub-item-count';
    cnt.innerHTML = `<strong>${kind.count}</strong> 件<br>查 ${fi.matched} 件`;
    row.appendChild(cnt);
    card.appendChild(row);

    const chips = document.createElement('div');
    chips.className = 'hub-chips';
    kind.attrNames.forEach(attr => {
      const idx = selected.indexOf(attr);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `hub-chip${idx >= 0 ? ' active' : ''}`;
      chip.textContent = idx >= 0 ? `${idx + 1} ${attr}` : attr;
      chip.addEventListener('click', ev => {
        ev.stopPropagation();
        const nextList = selected.slice();
        toggleInList(nextList, attr);
        settings.kindAttrs[kind.name] = nextList;
        saveSettings();
        renderEquipmentView();
        renderNav();
        updateFooterUI();
      });
      chips.appendChild(chip);
    });

    if (category === 'weapon') {
      const fBtn = document.createElement('button');
      fBtn.type = 'button';
      fBtn.className = `hub-btn-sm${forced ? ' danger' : ''}`;
      fBtn.textContent = forced ? '全部例外 ✓' : '全部例外';
      fBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        toggleInList(settings.kindForce, kind.name);
        if (kindForced(kind) && !settings.kindOn.includes(kind.name)) settings.kindOn.push(kind.name);
        saveSettings();
        renderEquipmentView();
        renderNav();
        updateFooterUI();
      });
      chips.appendChild(fBtn);
    }

    const expanded = settings.expandedKinds.includes(kind.name);
    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'hub-btn-sm';
    expBtn.style.marginLeft = 'auto';
    expBtn.textContent = expanded ? '收起 ▴' : '明細 ▾';
    expBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      toggleInList(settings.expandedKinds, kind.name);
      renderEquipmentView();
    });
    chips.appendChild(expBtn);
    card.appendChild(chips);

    if (expanded) card.appendChild(buildKindDetail(kind, category, selected));

    card.addEventListener('click', ev => {
      if (ev.target.closest('button')) return;
      if (Date.now() - state.lastToggleAt < 300) return;
      state.lastToggleAt = Date.now();
      if (muted) {
        if (!settings.kindOn.includes(kind.name)) settings.kindOn.push(kind.name);
        clearGroupOff(kind);
        if (category === 'weapon' && kindFloatInfo(kind).matched === 0 && !settings.kindForce.includes(kind.name)) {
          settings.kindForce.push(kind.name);
        }
      } else {
        settings.kindOn = settings.kindOn.filter(n => n !== kind.name);
        settings.kindForce = settings.kindForce.filter(n => n !== kind.name);
        setAllGroupOff(kind);
      }
      saveSettings();
      renderEquipmentView();
      renderNav();
      updateFooterUI();
    });

    return card;
  }

  function buildKindDetail(kind, category, selected) {
    const box = document.createElement('div');
    box.className = 'hub-detail-list';

    const groups = {};
    const order = [];
    kind.items.forEach(item => {
      const key = category === 'weapon' ? itemGroupKey(item) : `${itemGroupKey(item)}|uid:${item.uid || Math.random()}`;
      if (!groups[key]) { groups[key] = { item, count: 0, key }; order.push(groups[key]); }
      groups[key].count++;
    });

    order.sort((a, b) => {
      const fa = itemFloat(a.item, selected);
      const fb = itemFloat(b.item, selected);
      return (fb ? fb.total : -999) - (fa ? fa.total : -999);
    });

    order.forEach(g => {
      const item = g.item;
      const f = itemFloat(item, selected);
      const gForced = settings.kindForceGroups.includes(g.key);
      const gOff = settings.groupOff.includes(g.key) || (category !== 'weapon' && item.uid && settings.itemOff.includes(item.uid));
      const willQuery = kindIncluded(kind) && !gOff &&
        (category !== 'weapon' || kindForced(kind) || gForced || floatMatches(f, category, selected));

      const row = document.createElement('div');
      row.className = 'hub-detail-row';
      const fText = category === 'weapon' && selected.length
        ? (f ? `${selected[0]}浮動 ${floatValueText(f.total)}` : `${selected[0]}浮動未知`) : '';
      const scrollTxt = item.scrolls != null ? `可升級 ${item.scrolls} 次（剩 ${item.scrolls} 格）` : '可升級未知';
      row.innerHTML = `
        <div style="min-width:0;flex:1">
          <div>${escapeHtml(statsToText(item.stats))}・${escapeHtml(scrollTxt)} ×${g.count}</div>
          ${fText ? `<div style="font-size:10.5px;color:var(--muted)">${escapeHtml(fText)}</div>` : ''}
        </div>
        <button type="button" class="hub-btn-sm ${willQuery ? 'active' : ''}">${willQuery ? '查價 ✓' : '略過'}</button>
      `;
      row.querySelector('button').addEventListener('click', ev => {
        ev.stopPropagation();
        if (category === 'weapon') {
          if (kindForced(kind) && willQuery) {
            settings.kindForce = settings.kindForce.filter(n => n !== kind.name);
            order.forEach(o => {
              if (o.key !== g.key && !settings.kindForceGroups.includes(o.key)) settings.kindForceGroups.push(o.key);
            });
            settings.kindForceGroups = settings.kindForceGroups.filter(k => k !== g.key);
          } else {
            toggleInList(settings.kindForceGroups, g.key);
            if (settings.kindForceGroups.includes(g.key)) {
              settings.groupOff = settings.groupOff.filter(k => k !== g.key);
              if (!settings.kindOn.includes(kind.name)) settings.kindOn.push(kind.name);
            }
          }
        } else {
          if (willQuery) {
            if (item.uid && !settings.itemOff.includes(item.uid)) settings.itemOff.push(item.uid);
          } else {
            kind.items.forEach(it => {
              if (it.uid && it.uid !== item.uid && !settings.itemOff.includes(it.uid)) settings.itemOff.push(it.uid);
            });
            settings.itemOff = settings.itemOff.filter(u => u !== item.uid);
            settings.groupOff = settings.groupOff.filter(k => k !== itemGroupKey(item));
            if (!settings.kindOn.includes(kind.name)) settings.kindOn.push(kind.name);
          }
          const allOff = kind.items.every(it =>
            settings.groupOff.includes(itemGroupKey(it)) || (it.uid && settings.itemOff.includes(it.uid))
          );
          if (allOff) settings.kindOn = settings.kindOn.filter(n => n !== kind.name);
        }
        saveSettings();
        renderEquipmentView();
        renderNav();
        updateFooterUI();
      });
      box.appendChild(row);
    });
    return box;
  }

  function renderConsumablesView() {
    const el = dom.views.consumable;
    el.innerHTML = '';
    const pending = state.pending;
    if (!pending?.consumables?.length) {
      el.innerHTML = `<div class="hub-empty"><strong>沒有消耗品資料</strong>${
        settings.scanType === 'equipment' ? '目前掃描範圍設定為「僅掃裝備」。' : '請先執行背包掃描，或背包內無消耗品。'
      }</div>`;
      return;
    }

    [['scroll', '卷軸'], ['consumable', '消耗品']].forEach(([catKey, catLabel]) => {
      const items = pending.consumables.filter(it => (it.category || 'consumable') === catKey);
      if (!items.length) return;
      const selCount = items.filter(it => settings.consumableOn.includes(it.name)).length;
      const foldKey = `cat:consumable:${catKey}`;

      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'hub-group-head';
      head.innerHTML = `
        <span>${catLabel}（${selCount}/${items.length} 種）</span>
        <span style="margin-left:auto;display:flex;align-items:center;gap:8px">
          <span class="hub-btn-sm" data-cat-all>${selCount === items.length ? '取消全選' : '一鍵全選'}</span>
          <span>${settings.folded[foldKey] ? '▸' : '▾'}</span>
        </span>
      `;
      head.querySelector('[data-cat-all]').addEventListener('click', ev => {
        ev.stopPropagation();
        if (selCount === items.length) {
          const names = new Set(items.map(i => i.name));
          settings.consumableOn = settings.consumableOn.filter(n => !names.has(n));
        } else {
          items.forEach(i => { if (!settings.consumableOn.includes(i.name)) settings.consumableOn.push(i.name); });
        }
        saveSettings();
        renderConsumablesView();
        renderNav();
        updateFooterUI();
      });
      head.addEventListener('click', () => {
        settings.folded[foldKey] = !settings.folded[foldKey];
        saveSettings();
        renderConsumablesView();
      });
      el.appendChild(head);
      if (settings.folded[foldKey]) return;

      items.forEach(item => {
        const on = settings.consumableOn.includes(item.name);
        const card = document.createElement('div');
        card.className = `hub-card${on ? '' : ' muted-card'}`;
        card.style.cursor = 'pointer';
        const row = document.createElement('div');
        row.className = 'hub-item-row';
        row.appendChild(makeThumb(item.name, item.icon));
        const info = document.createElement('div');
        info.className = 'hub-item-info';
        info.innerHTML = `
          <div class="hub-item-name">${escapeHtml(item.name)}</div>
          <div class="hub-item-sub">${on ? '已選取・查詢同名最低單價' : '點擊選取加入查價'}</div>
        `;
        row.appendChild(info);
        const cnt = document.createElement('div');
        cnt.className = 'hub-item-count';
        cnt.innerHTML = `<strong>${formatNumber(item.qty)}</strong> 個`;
        row.appendChild(cnt);
        card.appendChild(row);
        card.addEventListener('click', () => {
          toggleInList(settings.consumableOn, item.name);
          saveSettings();
          renderConsumablesView();
          renderNav();
          updateFooterUI();
        });
        el.appendChild(card);
      });
    });
  }

  function sortResults(rows) {
    return rows.slice().sort((a, b) => {
      const ca = CATEGORY_ORDER.indexOf(a.category);
      const cb = CATEGORY_ORDER.indexOf(b.category);
      if (ca !== cb) return ca - cb;
      if (a.name !== b.name) return a.name.localeCompare(b.name, 'zh-Hant');
      for (const n of a.selected) {
        const va = a.stats[n] ?? 0;
        const vb = b.stats[n] ?? 0;
        if (va !== vb) return vb - va;
      }
      return (a.listing ? a.listing.price : Infinity) - (b.listing ? b.listing.price : Infinity);
    });
  }

  function renderResults() {
    const el = dom.views.result;
    if (!el) return;
    el.innerHTML = '';

    if (state.compareProgress) {
      const cp = state.compareProgress;
      const pct = cp.total > 0 ? Math.round((cp.done / cp.total) * 100) : 0;
      const perSec = settings.querySpeed === 'none' ? 1 : settings.querySpeed === 'smooth' ? 1.6 : settings.querySpeed === 'fast' ? 4 : 10;
      const rem = Math.max(0, (cp.total - cp.done) * perSec);
      const remTxt = rem >= 60 ? `${Math.floor(rem / 60)} 分 ${rem % 60} 秒` : `${rem} 秒`;
      const pCard = document.createElement('div');
      pCard.className = 'hub-card';
      pCard.innerHTML = `
        <div style="display:flex;justify-content:space-between;font-weight:800;margin-bottom:6px">
          <span>正在比對市場價格</span>
          <span style="color:var(--accent)">${pct}%</span>
        </div>
        <div class="hub-progress-track" style="height:6px;margin-bottom:8px">
          <div class="hub-progress-fill" style="width:${pct}%"></div>
        </div>
        <div style="font-size:11.5px;color:var(--muted)">
          進度 ${cp.done} / ${cp.total} 組${cp.current ? `・目前：${escapeHtml(cp.current)}` : ''}<br>
          預估剩餘約 ${remTxt}
        </div>
      `;
      el.appendChild(pCard);
    }

    if (!state.results.length) {
      if (!state.compareProgress) {
        el.innerHTML = `<div class="hub-empty"><strong>尚無比價結果</strong>先掃描背包並選取品項後，執行「開始比價」。</div>`;
      }
      return;
    }

    const stallInfo = getStallSlotStats();
    const selSlots = selectedListSlots();
    const remainAfterSel = stallInfo.free - selSlots;
    const isOverSlots = stallInfo.known && selSlots > stallInfo.free;

    const quotaCard = document.createElement('div');
    quotaCard.className = 'hub-card';
    quotaCard.style.cssText = `padding:9px 11px;margin-bottom:8px;${isOverSlots ? 'border-color:var(--danger);background:var(--danger-soft)' : ''}`;
    quotaCard.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <div style="font-size:12px;line-height:1.5">
          ${stallInfo.known
            ? `<strong>攤位格數：${stallInfo.used} / ${stallInfo.max}</strong>（剩餘 <strong style="color:${stallInfo.free > 0 ? 'var(--accent)' : 'var(--danger)'}">${stallInfo.free}</strong> 格）`
            : `<strong>攤位格數：尚未同步</strong>（上限 50 格）`
          }
          <div style="font-size:11px;color:${isOverSlots ? 'var(--danger)' : 'var(--muted)'};font-weight:${isOverSlots ? '700' : '400'}">
            ${stallInfo.known
              ? (isOverSlots
                  ? `⚠️ 已勾選 ${selSlots} 格，超出上限 ${selSlots - stallInfo.free} 格，請減少勾選或數量！`
                  : `本次已勾選 ${selSlots} 格｜還可再勾 <strong style="color:var(--accent)">${remainAfterSel}</strong> 格`)
              : `本次已勾選 ${selSlots} 格（點擊右側同步目前攤位剩餘格數）`
            }
          </div>
        </div>
        <button type="button" class="hub-btn-sm" data-r-sync-stall ${state.stallLoading ? 'disabled' : ''}>${state.stallLoading ? '同步中…' : '同步攤位'}</button>
      </div>
    `;
    quotaCard.querySelector('[data-r-sync-stall]')?.addEventListener('click', () => refreshStall(false));
    el.appendChild(quotaCard);

    const anyChecked = state.results.some(r => listSelOf(r).on);
    const allChecked = state.results.every(r => listSelOf(r).on);
    const bar = document.createElement('div');
    bar.className = 'hub-section-bar';
    bar.style.marginTop = '0';
    bar.innerHTML = `
      <span class="hub-section-title">查價結果（${state.results.length} 項）</span>
      <div style="display:flex;gap:6px">
        <button type="button" class="hub-btn-sm" data-r-csv="copy">複製CSV</button>
        <button type="button" class="hub-btn-sm" data-r-csv="dl">下載CSV</button>
        <button type="button" class="hub-btn-sm ${anyChecked ? 'active' : ''}" data-r-all>${anyChecked ? '取消全選' : (stallInfo.known ? `自動勾滿(${stallInfo.free}格)` : '全選上架')}</button>
      </div>
    `;
    bar.querySelector('[data-r-csv="copy"]').addEventListener('click', copyCsv);
    bar.querySelector('[data-r-csv="dl"]').addEventListener('click', downloadCsv);
    bar.querySelector('[data-r-all]').addEventListener('click', () => {
      if (anyChecked) {
        state.results.forEach(r => { listSelOf(r).on = false; });
        renderResults();
        updateFooterUI();
        return;
      }
      const st = getStallSlotStats();
      if (st.known && st.free <= 0) {
        window.alert(`攤位目前已滿（${st.used} / ${st.max} 格），沒有剩餘格數可勾選。`);
        return;
      }
      let usedBySel = 0;
      let hitCap = false;
      sortResults(state.results).forEach(r => {
        const sel = listSelOf(r);
        if (!st.known) {
          sel.on = true;
          if (!sel.qty || sel.qty < 1) sel.qty = listMaxQty(r);
          return;
        }
        const left = st.free - usedBySel;
        if (left <= 0) {
          sel.on = false;
          hitCap = true;
          return;
        }
        if (r.category === 'consumable') {
          sel.on = true;
          sel.qty = listMaxQty(r);
          usedBySel += 1;
        } else {
          const want = listMaxQty(r);
          const take = Math.min(want, left);
          sel.on = true;
          sel.qty = take;
          usedBySel += take;
          if (take < want) hitCap = true;
        }
      });
      if (hitCap && st.known) {
        setStatus(`已依攤位剩餘 ${st.free} 格自動勾選 ${usedBySel} 格（達上限停止）`);
      }
      renderResults();
      updateFooterUI();
    });
    el.appendChild(bar);

    let lastCat = null;
    sortResults(state.results).forEach(row => {
      if (row.category !== lastCat) {
        lastCat = row.category;
        const h = document.createElement('div');
        h.className = 'hub-section-title';
        h.style.margin = '12px 0 6px';
        h.textContent = `— ${CATEGORY_LABELS[row.category] || '其他'} —`;
        el.appendChild(h);
      }
      el.appendChild(buildResultCard(row));
    });
  }

  function buildResultCard(row) {
    const sel = listSelOf(row);
    const card = document.createElement('div');
    card.className = 'hub-card';

    const top = document.createElement('div');
    top.className = 'hub-item-row';

    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = `hub-check-btn${sel.on ? ' active' : ''}`;
    checkBtn.textContent = '✓';
    checkBtn.title = '勾選加入批量上架';
    checkBtn.addEventListener('click', () => {
      if (!sel.on) {
        const st = getStallSlotStats();
        if (st.known) {
          const remain = st.free - selectedListSlots();
          if (remain <= 0) {
            window.alert(`攤位剩餘格數已滿（目前 ${st.used}/${st.max}，本次已勾 ${selectedListSlots()} 格），請先取消其他項目再勾選。`);
            return;
          }
          if (row.category === 'consumable') {
            sel.qty = listMaxQty(row);
          } else {
            const want = (sel.qty && sel.qty >= 1) ? sel.qty : listMaxQty(row);
            sel.qty = Math.min(want, remain);
            if (sel.qty < want) {
              setStatus(`攤位僅剩 ${remain} 格，已將「${row.name}」上架數自動調整為 ${sel.qty}`);
            }
          }
        } else if (!sel.qty || sel.qty < 1) {
          sel.qty = listMaxQty(row);
        }
        sel.on = true;
      } else {
        sel.on = false;
      }
      renderResults();
      updateFooterUI();
    });
    top.appendChild(checkBtn);
    top.appendChild(makeThumb(row.name, row.icon));

    const tagText = row.category === 'consumable'
      ? (row.listing ? '最低單價' : '無符合')
      : row.matchType === 'exact' ? '同素質'
      : row.matchType === 'near' ? '最接近↑'
      : row.matchType === 'lowered' ? `降階 -${row.loweredBy || ''}`
      : row.matchType === 'nameonly' ? '未過濾' : '無符合';
    const tagCls = row.matchType === 'exact' ? 'exact'
      : (row.matchType === 'near' || row.matchType === 'lowered' || row.matchType === 'nameonly') ? 'near' : 'none';

    const info = document.createElement('div');
    info.className = 'hub-item-info';
    info.innerHTML = `
      <div class="hub-item-name">
        <span>${escapeHtml(row.name)} ×${row.count}</span>
        <span class="hub-tag ${tagCls}">${escapeHtml(tagText)}</span>
        ${row.floatTotal != null ? `<span class="hub-tag float">浮動 ${floatValueText(row.floatTotal)}</span>` : ''}
      </div>
    `;
    top.appendChild(info);
    card.appendChild(top);

    const applyHot = row.category === 'consumable' ? settings.hotApplyConsume : settings.hotApplyEquip;
    const sellerRatio = row.marketCount ? (row.marketSellers || 0) / row.marketCount : 0;
    const hot = applyHot && settings.hotMode === 'ratio'
      ? (row.marketCount >= 10 && sellerRatio >= 0.3 ? '熱門' : row.marketCount >= 3 && sellerRatio >= 0.15 ? '普通' : '冷門')
      : (row.marketCount >= 10 ? '熱門' : row.marketCount >= 3 ? '普通' : '冷門');
    const hotCls = hot === '熱門' ? 'hot' : hot === '普通' ? 'mid' : '';
    const refPrice = sel.on ? sel.price : defaultListPrice(row);
    const netPrice = refPrice > 0 ? Math.floor(refPrice * 0.95) : null;
    const hasNpc = row.sellPrice != null;
    const npcDiff = (netPrice != null && hasNpc) ? (netPrice - row.sellPrice) : null;
    const netCls = (npcDiff != null && npcDiff <= 0) ? 'mid' : '';

    let col3Label = '次低價';
    let col3Val = formatCompactPrice(row.marketSecondPrice);
    let col3Cls = '';
    if (hasNpc) {
      if (npcDiff == null) {
        col3Label = '對比商店';
        col3Val = '—';
      } else if (npcDiff > 0) {
        col3Label = '比NPC多賺';
        col3Val = `+${formatCompactPrice(npcDiff)}`;
        col3Cls = 'good';
      } else if (npcDiff === 0) {
        col3Label = '建議賣NPC';
        col3Val = '與商店打平';
        col3Cls = 'mid';
      } else {
        col3Label = '建議賣NPC';
        col3Val = `虧 ${formatCompactPrice(Math.abs(npcDiff))}`;
        col3Cls = 'hot';
      }
    } else if (row.listing && row.marketSecondPrice && row.listing.price < row.marketSecondPrice * 0.9) {
      col3Cls = 'good';
    }

    const metrics = document.createElement('div');
    metrics.className = 'hub-metrics';
    metrics.innerHTML = `
      <div class="hub-metric ${hotCls}"><b>${hot}</b>${row.marketCount}${row.truncated ? '+' : ''}筆${row.marketSellers ? `/${row.marketSellers}人` : ''}</div>
      <div class="hub-metric ${netCls}"><b>稅後實拿 (-5%)</b>${netPrice != null ? formatCompactPrice(netPrice) : '—'}</div>
      <div class="hub-metric ${col3Cls}"><b>${col3Label}</b>${col3Val}</div>
    `;
    card.appendChild(metrics);

    const detail = document.createElement('div');
    detail.style.cssText = 'font-size:11.5px;color:var(--muted);line-height:1.55';
    if (row.category === 'consumable') {
      if (row.listing) {
        const qtyTxt = row.listing.quantity != null ? `（掛單 ×${formatNumber(row.listing.quantity)}）` : '';
        const mainLine = `估值合計 ${formatNumber(row.listing.price * row.count)}${qtyTxt}${row.listing.seller ? `・賣家 ${row.listing.seller}` : ''}`;
        const skipList = Array.isArray(row.skippedSmallLots) ? row.skippedSmallLots : [];
        const skipHint = skipList.length
          ? `<div style="color:var(--accent)">已略過 ${skipList.length} 筆小量低價（${skipList.slice(0, 2).map(s => `${formatCompactPrice(s.price)}×${s.qty}`).join('、')}${skipList.length > 2 ? '…' : ''}）→ 跟隨大量主流價</div>`
          : '';
        detail.innerHTML = `<div>${escapeHtml(mainLine)}</div>${skipHint}`;
      } else {
        detail.textContent = `市場查無同名商品${row.truncated ? '（已達翻頁上限）' : ''}`;
      }
    } else {
      const mineStats = row.selected.length
        ? row.selected.map(n => `${n} ${row.stats[n] ?? 0}`).join('・') : '未選屬性';
      const mineLine = `我的：${mineStats}${row.scrolls != null ? `・可升級 ${row.scrolls} 次` : ''}`;
      const floatLine = row.floatDiffs
        ? `浮動：${row.selected.map((n, i) => `${n} ${floatValueText(row.floatDiffs[i])}`).join('・')}` : '';
      let marketLine = '市場：查無符合商品';
      if (row.listing) {
        const mStats = row.selected.map((n, i) => {
          const val = row.listing.stats[n] ?? '未知';
          const d = row.diffs ? row.diffs[i] : 0;
          return `${escapeHtml(n)} ${escapeHtml(val)}${d > 0 ? ` <span class="hub-diff-up">(+${d})</span>` : ''}`;
        }).join('・');
        const mScroll = row.listing.scrolls != null ? `・剩 ${row.listing.scrolls} 格` : '';
        marketLine = `市場：${mStats || '同名'}${mScroll}${row.listing.seller ? `・賣家 ${escapeHtml(row.listing.seller)}` : ''}`;
      }
      detail.innerHTML = `<div>${escapeHtml(mineLine)}</div>${floatLine ? `<div style="color:var(--accent)">${escapeHtml(floatLine)}</div>` : ''}<div>${marketLine}</div>`;
    }
    card.appendChild(detail);

    const leftMeta = [];
    if (row.sellPrice != null) leftMeta.push(`NPC 出售 ${formatNumber(row.sellPrice)}`);
    if (row.marketSecondPrice != null && (hasNpc || row.category !== 'consumable')) {
      const thirdPart = row.marketThirdPrice != null ? `／三低 ${formatCompactPrice(row.marketThirdPrice)}` : '';
      const dumpWarn = (row.listing && row.listing.price < row.marketSecondPrice * 0.8) ? '（首低疑急售）' : '';
      leftMeta.push(`${hasNpc ? `次低 ${formatCompactPrice(row.marketSecondPrice)}` : ''}${hasNpc ? thirdPart : (row.marketThirdPrice != null ? `三低 ${formatCompactPrice(row.marketThirdPrice)}` : '')}${dumpWarn}`.replace(/^／/, ''));
    }
    if (!hasNpc && row.listing) leftMeta.push(`稅後總值 ${formatCompactPrice(Math.floor(refPrice * 0.95) * row.count)}`);

    const pBar = document.createElement('div');
    pBar.className = 'hub-price-bar';
    pBar.innerHTML = `
      <span style="font-size:11px;color:var(--muted)">${escapeHtml(leftMeta.join('・'))}</span>
      <span>${row.listing ? `<span class="hub-price-main">${formatNumber(row.listing.price)}</span> <span style="font-size:11px;color:var(--muted)">楓幣／件</span>` : '<span style="color:var(--muted)">無報價</span>'}</span>
    `;
    card.appendChild(pBar);

    if (sel.on) {
      const box = document.createElement('div');
      box.className = 'hub-list-box';
      const maxQ = listMaxQty(row);
      const basePrice = row.listing ? row.listing.price : 0;

      box.innerHTML = `
        <div class="hub-stepper-row">
          <span style="color:var(--muted);width:32px">數量</span>
          <button type="button" class="hub-btn-sm" data-q="-1">−</button>
          <input type="number" min="1" max="${maxQ}" value="${sel.qty}" data-q-inp />
          <button type="button" class="hub-btn-sm" data-q="1">+</button>
          <span style="color:var(--muted);font-size:11px">/ ${maxQ}</span>
        </div>
        <div class="hub-stepper-row">
          <span style="color:var(--muted);width:32px">單價</span>
          <button type="button" class="hub-btn-sm" data-p="-1">−1%</button>
          <input type="number" min="1" value="${sel.price}" data-p-inp />
          <button type="button" class="hub-btn-sm" data-p="1">+1%</button>
          <span class="hub-tag" data-p-badge></span>
        </div>
        <div style="font-size:11px;color:var(--muted);display:flex;justify-content:space-between" data-net-preview></div>
      `;

      const qInp = box.querySelector('[data-q-inp]');
      const pInp = box.querySelector('[data-p-inp]');
      const pBadge = box.querySelector('[data-p-badge]');
      const netPreview = box.querySelector('[data-net-preview]');

      const syncPriceUI = () => {
        pInp.value = sel.price;
        if (sel.custom) {
          pBadge.textContent = '自訂';
        } else if (sel.pct === 0) {
          pBadge.textContent = settings.autoUndercutOne ? '-1 搶先' : '時價';
        } else {
          pBadge.textContent = `${sel.pct > 0 ? '+' : ''}${sel.pct}%`;
        }
        const unitNet = Math.floor((sel.price || 0) * 0.95);
        const totalNet = unitNet * sel.qty;
        netPreview.innerHTML = `<span>上架稅後實拿（扣5%）</span><strong style="color:var(--accent)">${formatNumber(unitNet)}／件${sel.qty > 1 ? `（共 ${formatNumber(totalNet)}）` : ''}</strong>`;
      };
      syncPriceUI();

      const clampEquipSlotQty = nextVal => {
        let v = Math.max(1, Math.min(maxQ, nextVal));
        if (row.category !== 'consumable') {
          const st = getStallSlotStats();
          if (st.known) {
            const otherSlots = selectedListSlots() - rowSlotsCost(row);
            const maxAllowed = Math.max(1, st.free - otherSlots);
            if (v > maxAllowed) {
              v = maxAllowed;
              setStatus(`受攤位剩餘格數限制，此項最多上架 ${maxAllowed} 件`);
            }
          }
        }
        return v;
      };
      box.querySelectorAll('[data-q]').forEach(btn => {
        btn.addEventListener('click', () => {
          sel.qty = clampEquipSlotQty(sel.qty + Number(btn.dataset.q));
          renderResults();
          updateFooterUI();
        });
      });
      qInp.addEventListener('change', () => {
        sel.qty = clampEquipSlotQty(parseInt(qInp.value, 10) || 1);
        renderResults();
        updateFooterUI();
      });

      box.querySelectorAll('[data-p]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!basePrice) return;
          sel.custom = false;
          sel.pct = (sel.pct || 0) + Number(btn.dataset.p);
          sel.price = sel.pct === 0
            ? defaultListPrice(row)
            : Math.max(1, Math.round(basePrice * (1 + sel.pct / 100)));
          syncPriceUI();
        });
      });
      pInp.addEventListener('change', () => {
        sel.price = Math.max(1, parseInt(pInp.value, 10) || 1);
        sel.custom = true;
        sel.pct = null;
        syncPriceUI();
      });

      card.appendChild(box);
    }

    return card;
  }

  function renderStall() {
    const el = dom.views.stall;
    if (!el) return;
    el.innerHTML = '';
    const mine = state.stall;
    if (!mine) {
      el.innerHTML = `<div class="hub-empty"><strong>尚無攤位資訊</strong>點擊下方「重新整理我的攤位」同步自由市場攤位狀態。</div>`;
      return;
    }

    const listings = mine.listings || [];
    const kpi = document.createElement('div');
    kpi.className = 'hub-kpi-grid';
    kpi.innerHTML = `
      <div class="hub-kpi"><strong>${mine.open ? '營業中' : '休息中'}</strong><span>${escapeHtml(mine.title || '我的攤位')}</span></div>
      <div class="hub-kpi"><strong>${mine.count ?? listings.length} / 50</strong><span>攤位格數</span></div>
      <div class="hub-kpi accent"><strong>${formatCompactPrice(mine.proceeds || 0)}</strong><span>待領收益</span></div>
    `;
    el.appendChild(kpi);

    if (!listings.length) {
      el.insertAdjacentHTML('beforeend', `<div class="hub-empty">攤位目前沒有架上商品。</div>`);
      return;
    }

    listings.forEach(item => {
      const card = document.createElement('div');
      card.className = 'hub-card';
      const row = document.createElement('div');
      row.className = 'hub-item-row';
      row.appendChild(makeThumb(item.name, item.icon));
      const info = document.createElement('div');
      info.className = 'hub-item-info';
      info.innerHTML = `
        <div class="hub-item-name">${escapeHtml(item.name || '(未知)')} ×${item.qty || 1}</div>
        <div class="hub-item-sub">${item.gear ? '裝備' : '消耗品'}</div>
      `;
      row.appendChild(info);
      const price = document.createElement('div');
      price.className = 'hub-item-count';
      price.innerHTML = `<strong style="color:var(--accent)">${formatNumber(item.price || 0)}</strong><br>楓幣／件`;
      row.appendChild(price);
      card.appendChild(row);
      el.appendChild(card);
    });
  }

  function renderSettingsDrawer() {
    const el = dom.settingsDrawer;
    el.innerHTML = `
      <div class="hub-section-bar" style="margin-top:0">
        <span class="hub-section-title">偏好設定</span>
        <button type="button" class="hub-btn-sm active" data-s-close>完成</button>
      </div>

      <div class="hub-card">
        <div class="hub-setting-row">
          <span>介面配色主題</span>
          <select class="hub-select" data-s="theme">
            <option value="slate" ${settings.theme === 'slate' ? 'selected' : ''}>曜石暗夜</option>
            <option value="ivory" ${settings.theme === 'ivory' ? 'selected' : ''}>極簡晨白</option>
            <option value="amber" ${settings.theme === 'amber' ? 'selected' : ''}>楓語暖金</option>
            <option value="jade" ${settings.theme === 'jade' ? 'selected' : ''}>森野青翠</option>
          </select>
        </div>
        <div class="hub-setting-row">
          <span>縮小顯示樣式</span>
          <select class="hub-select" data-s="collapseStyle">
            <option value="orb" ${settings.collapseStyle === 'orb' ? 'selected' : ''}>可拖曳懸浮球</option>
            <option value="pill" ${settings.collapseStyle === 'pill' ? 'selected' : ''}>底部精簡條</option>
          </select>
        </div>
        <div class="hub-setting-row">
          <span>查詢節奏（防偵測）</span>
          <select class="hub-select" data-s="querySpeed">
            <option value="normal" ${settings.querySpeed === 'normal' ? 'selected' : ''}>擬人正常（保守）</option>
            <option value="fast" ${settings.querySpeed === 'fast' ? 'selected' : ''}>快速（40% 間隔）</option>
            <option value="smooth" ${settings.querySpeed === 'smooth' ? 'selected' : ''}>流暢（0.8～1.5秒・推薦）</option>
            <option value="none" ${settings.querySpeed === 'none' ? 'selected' : ''}>無等待</option>
          </select>
        </div>
        <div class="hub-setting-row">
          <span>市場查詢最大頁數</span>
          <select class="hub-select" data-s="maxPages">
            ${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${settings.maxPages === n ? 'selected' : ''}>最多 ${n} 頁</option>`).join('')}
          </select>
        </div>
        <div class="hub-setting-row">
          <span>查無結果時降階次數</span>
          <select class="hub-select" data-s="lowerSteps">
            ${[0, 1, 2, 3, 4, 5].map(n => `<option value="${n}" ${settings.lowerSteps === n ? 'selected' : ''}>降階 ${n} 次</option>`).join('')}
          </select>
        </div>
        <div class="hub-setting-row">
          <span>上架自動減 1 楓幣（優先排序）</span>
          <button type="button" class="hub-btn-sm ${settings.autoUndercutOne ? 'active' : ''}" data-undercut>${settings.autoUndercutOne ? '開啟（-1 搶先）' : '關閉（依時價）'}</button>
        </div>
        <div class="hub-setting-row">
          <span>消耗品略過小量低價單</span>
          <button type="button" class="hub-btn-sm ${settings.skipSmallConsumableLots ? 'active' : ''}" data-skip-small-lots>${settings.skipSmallConsumableLots ? '開啟（自動對比大量價）' : '關閉（取絕對最低）'}</button>
        </div>
        <div class="hub-setting-row">
          <span>熱門度判斷模式</span>
          <select class="hub-select" data-s="hotMode">
            <option value="count" ${settings.hotMode === 'count' ? 'selected' : ''}>依掛單筆數</option>
            <option value="ratio" ${settings.hotMode === 'ratio' ? 'selected' : ''}>依賣家分散比例</option>
          </select>
        </div>
        <div class="hub-setting-row">
          <span>比例熱門套用範圍</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="hub-btn-sm ${settings.hotApplyEquip ? 'active' : ''}" data-hot="equip">裝備</button>
            <button type="button" class="hub-btn-sm ${settings.hotApplyConsume ? 'active' : ''}" data-hot="consume">消耗</button>
          </div>
        </div>
      </div>

      <div class="hub-card">
        <div class="hub-section-title" style="margin-bottom:4px">交易所小幫手</div>
        <div class="hub-setting-row">
          <span>切入小幫手自動進入交易所</span>
          <button type="button" class="hub-btn-sm ${settings.ex.autoEnterOnSwitch ? 'active' : ''}" data-ex-auto-enter>${settings.ex.autoEnterOnSwitch ? '開啟（自動導航）' : '關閉（手動進入）'}</button>
        </div>
        <div class="hub-setting-row">
          <span>計劃委託確認方式</span>
          <button type="button" class="hub-btn-sm ${settings.ex.planSingleConfirm ? 'active' : ''}" data-ex-single-cf>${settings.ex.planSingleConfirm ? '單段（填妥後確認）' : '雙段（填前＋送前）'}</button>
        </div>
        <div class="hub-setting-row">
          <span>自動交易手續費防呆</span>
          <button type="button" class="hub-btn-sm ${settings.ex.feeGuard ? 'active' : ''}" data-ex-fee-guard>${settings.ex.feeGuard ? '開啟（攔截低TP）' : '關閉'}</button>
        </div>
        <div class="hub-setting-row">
          <span>快捷工具</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="hub-btn-sm active" data-ex-s-sync>同步訂單/歷史</button>
            <button type="button" class="hub-btn-sm" data-ex-s-probe>探測元件</button>
          </div>
        </div>
      </div>


      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
          <span class="hub-section-title">巡邏與打 Boss（前置探測）</span>
          <span class="hub-tag near">唯讀收集</span>
        </div>
        <div style="font-size:10.5px;color:var(--muted);line-height:1.5;margin-bottom:6px">
          先在遊戲內切到「隊伍」或「地圖」畫面後點探測，會自動遮蔽 12 碼邀請碼與敏感欄位；僅讀取結構，不執行退隊／移動／開打。
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="hub-btn-sm active" data-mpb-probe-dom>探測隊伍／地圖</button>
          <button type="button" class="hub-btn-sm" data-mpb-probe-api>試查 Boss JSON</button>
        </div>
      </div>

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
          <span class="hub-section-title" style="display:flex;align-items:center;gap:5px">
            ${state.updater.available ? '<span class="hub-upd-dot"></span>' : ''}版本與自動更新
          </span>
          <span class="hub-tag ${state.updater.available ? 'near' : 'exact'}">v${escapeHtml(VERSION)}・${state.updater.available ? `有新版 v${escapeHtml(state.updater.available.version)}` : escapeHtml(activeSourceLabel())}</span>
        </div>
        <div style="font-size:10.5px;color:var(--muted);line-height:1.5;margin-bottom:6px">
          目前運行：${escapeHtml(activeSourceLabel())}（基底檔 v${escapeHtml(window.__szgHubRuntime?.baseVersion || VERSION)}）｜
          來源已內建（免設定帳號與 Repo），若 CSP 或網路阻擋會自動走 jsDelivr／GitHub Pages。
          ${window.__szgHubRuntime?.fallbackReason ? `<br><span style="color:var(--warn)">備援訊息：${escapeHtml(window.__szgHubRuntime.fallbackReason)}</span>` : ''}
        </div>
        <div class="hub-setting-row">
          <span>啟動時自動檢查更新</span>
          <button type="button" class="hub-btn-sm ${settings.updater.autoCheck ? 'active' : ''}" data-upd-toggle-auto>${settings.updater.autoCheck ? '開啟' : '關閉'}</button>
        </div>
        <div class="hub-setting-row">
          <span>發現新版時自動更新</span>
          <button type="button" class="hub-btn-sm ${settings.updater.autoApply ? 'active' : ''}" data-upd-toggle-apply>${settings.updater.autoApply ? '自動下載並重整' : '關閉（僅亮燈提醒）'}</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          <button type="button" class="hub-btn-sm active" data-upd-check ${state.updater.checking ? 'disabled' : ''}>${state.updater.checking ? '檢查中…' : '立即檢查更新'}</button>
          ${state.updater.available ? `<button type="button" class="hub-btn-sm active" style="background:var(--accent);color:var(--accent-text);border-color:transparent" data-upd-apply ${state.updater.updating ? 'disabled' : ''}>${state.updater.updating ? '更新中…' : `立即更新至 v${escapeHtml(state.updater.available.version)}`}</button>` : ''}
          ${(window.__szgHubRuntime?.activeSource && window.__szgHubRuntime.activeSource !== 'local') ? `<button type="button" class="hub-btn-sm danger" data-upd-rollback>退回內建版</button>` : ''}
        </div>
        ${(state.updater.statusText || state.updater.error) ? `<div style="font-size:10.5px;margin-top:6px;color:${state.updater.error ? 'var(--danger)' : 'var(--muted)'}">${escapeHtml(state.updater.error || state.updater.statusText)}</div>` : ''}
      </div>

      <div class="hub-card" style="display:flex;justify-content:space-between;align-items:center">
        <div>
          <div style="font-weight:700">匯出查價結果</div>
          <div style="font-size:11px;color:var(--muted)">輸出為 UTF-8 CSV 供 Excel / Numbers 開啟</div>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" class="hub-btn-sm" data-s-csv="copy">複製</button>
          <button type="button" class="hub-btn-sm active" data-s-csv="dl">下載</button>
        </div>
      </div>

      <div class="hub-card" style="display:flex;justify-content:space-between;align-items:center">
        <div>
          <div style="font-weight:700">清除快取與重設設定</div>
          <div style="font-size:11px;color:var(--muted)">還原全部預設值並清除暫存紀錄</div>
        </div>
        <button type="button" class="hub-btn-sm danger" data-s-reset>重設</button>
      </div>
    `;

    el.querySelector('[data-s-close]').addEventListener('click', () => toggleDrawer(null));
    el.querySelector('[data-s-csv="copy"]').addEventListener('click', copyCsv);
    el.querySelector('[data-s-csv="dl"]').addEventListener('click', downloadCsv);
    el.querySelectorAll('[data-s]').forEach(sel => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.s;
        settings[key] = (key === 'maxPages' || key === 'lowerSteps') ? Number(sel.value) : sel.value;
        saveSettings();
        rootEl.dataset.theme = settings.theme;
        rootEl.dataset.collapse = settings.collapseStyle;
        renderScanView();
        renderResults();
      });
    });
    el.querySelector('[data-undercut]').addEventListener('click', () => {
      settings.autoUndercutOne = !settings.autoUndercutOne;
      saveSettings();
      syncAutoUndercutPrices();
      renderSettingsDrawer();
      renderScanView();
      renderResults();
    });
    el.querySelector('[data-skip-small-lots]')?.addEventListener('click', () => {
      settings.skipSmallConsumableLots = !settings.skipSmallConsumableLots;
      saveSettings();
      renderSettingsDrawer();
      addLog(`消耗品自動略過小量低價單：${settings.skipSmallConsumableLots ? '已開啟（下次比價生效）' : '已關閉'}`);
    });
    el.querySelector('[data-hot="equip"]').addEventListener('click', () => {
      settings.hotApplyEquip = !settings.hotApplyEquip;
      saveSettings();
      renderSettingsDrawer();
      renderResults();
    });
    el.querySelector('[data-hot="consume"]').addEventListener('click', () => {
      settings.hotApplyConsume = !settings.hotApplyConsume;
      saveSettings();
      renderSettingsDrawer();
      renderResults();
    });
    el.querySelector('[data-ex-auto-enter]')?.addEventListener('click', () => {
      settings.ex.autoEnterOnSwitch = !settings.ex.autoEnterOnSwitch;
      saveSettings();
      renderSettingsDrawer();
      addLog(`切入小幫手自動進入交易所：${settings.ex.autoEnterOnSwitch ? '已開啟' : '已關閉'}`);
    });
    el.querySelector('[data-ex-single-cf]')?.addEventListener('click', () => {
      settings.ex.planSingleConfirm = !settings.ex.planSingleConfirm;
      saveSettings();
      renderSettingsDrawer();
      addLog(`計劃委託確認模式：${settings.ex.planSingleConfirm ? '單段（填妥後確認送出）' : '雙段確認'}`);
    });
    el.querySelector('[data-ex-fee-guard]')?.addEventListener('click', () => {
      settings.ex.feeGuard = !settings.ex.feeGuard;
      saveSettings();
      renderSettingsDrawer();
      addLog(`自動交易手續費防呆：${settings.ex.feeGuard ? '已開啟' : '已關閉'}`);
    });
    el.querySelector('[data-ex-s-sync]')?.addEventListener('click', () => {
      toggleDrawer(null);
      syncOrdersFromDrawer();
    });
    el.querySelector('[data-ex-s-probe]')?.addEventListener('click', diagnoseExchangeDom);
    el.querySelector('[data-mpb-probe-dom]')?.addEventListener('click', diagnoseMapPartyDom);
    el.querySelector('[data-mpb-probe-api]')?.addEventListener('click', probeBossRespawnsApi);
    el.querySelector('[data-upd-toggle-auto]')?.addEventListener('click', () => {
      settings.updater.autoCheck = !settings.updater.autoCheck;
      saveSettings();
      renderSettingsDrawer();
    });
    el.querySelector('[data-upd-toggle-apply]')?.addEventListener('click', () => {
      settings.updater.autoApply = !settings.updater.autoApply;
      saveSettings();
      if (settings.updater.autoApply && state.updater.available) {
        state.updater.statusText = `已開啟自動更新（目前有新版 v${state.updater.available.version}，可按「立即更新」或下次檢查時自動套用）`;
      }
      renderSettingsDrawer();
    });
    el.querySelector('[data-upd-check]')?.addEventListener('click', () => {
      checkForUpdates({ manual: true });
    });
    el.querySelector('[data-upd-apply]')?.addEventListener('click', () => performUpdateNow({ autoTriggered: false }));
    el.querySelector('[data-upd-rollback]')?.addEventListener('click', () => clearCachedUpdate());
    el.querySelector('[data-s-reset]').addEventListener('click', () => {
      if (!window.confirm('確定要重設所有設定並清除暫存資料嗎？')) return;
      stopExBot();
      stopBossPatrol();
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem(BOSS_META_KEY);
      localStorage.removeItem(BOSS_META_LEGACY_KEY);
      localStorage.removeItem(BOSS_HISTORY_KEY);
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(EX_HISTORY_KEY);
      localStorage.removeItem(EX_META_KEY);
      localStorage.removeItem(EX_GAME_HISTORY_KEY);
      localStorage.removeItem(QUIZ_LOCAL_BANK_KEY);
      localStorage.removeItem(QUIZ_CLOUD_BANK_KEY);
      localStorage.removeItem(QUIZ_PENDING_KEY);
      localStorage.removeItem(QUIZ_META_KEY);
      Object.assign(settings, defaultSettings());
      state.ex.history = [];
      state.ex.simPositions = {};
      state.ex.botMeta = {};
      state.ex.pendingOrders = [];
      state.ex.pendingUpdatedAt = 0;
      state.ex.gameHistory = [];
      state.ex.gameHistoryUpdatedAt = 0;
      state.boss.savedParty = null;
      state.boss.history = [];
      state.boss.bossList = [];
      state.quiz.localBank = {};
      state.quiz.cloudBank = {};
      state.quiz.pendingQueue = [];
      state.quiz.meta = { cloudUpdatedAt: '', lastSyncAt: 0, lastUploadAt: 0, cloudCount: 0 };
      state.quiz.capturedKeysThisSession = {};
      state.quiz.currentAnswerInfo = null;
      clearQuizOptionHighlights();
      state.pending = null;
      state.results = [];
      state.listSel = {};
      rootEl.dataset.theme = settings.theme;
      rootEl.dataset.collapse = settings.collapseStyle;
      renderAll();
      toggleDrawer(null);
    });
  }

  function renderExchangeDash() {
    const el = dom.views.ex_dash;
    if (!el) return;
    const ex = state.ex;
    const cfg = settings.ex;
    const dailyPnl = exDailyPnl();
    const sym = ex.symbol;
    const ticker = sym ? sym.replace(/USDT$/i, '') : '';
    const pos = getActivePosition(sym);
    const posStats = pos ? calcPositionStats(pos, ex.price) : null;
    const stratName = cfg.strategy === 'price' ? '目標價觸發'
      : cfg.strategy === 'ma' ? `${cfg.maSource === 'kline' ? `${cfg.maTf} ` : ''}MA${cfg.maShort}/${cfg.maLong}` : `網格 ${cfg.gridCount} 格`;
    const pendConf = analyzePendingConflicts();
    const maKInfo = cfg.strategy === 'ma' && cfg.maSource === 'kline' ? ex.maCache[`${sym}_${cfg.maTf || '5m'}`] : null;
    const dirLabelShort = cfg.directionMode === 'both' ? '雙向' : cfg.directionMode === 'long' ? '僅多' : '僅空';
    const shortMa = cfg.strategy === 'ma' ? calcMA(ex.priceHistory, cfg.maShort) : null;
    const longMa = cfg.strategy === 'ma' ? calcMA(ex.priceHistory, cfg.maLong) : null;
    const updatedTxt = ex.lastUpdatedAt
      ? `即時 ${new Date(ex.lastUpdatedAt).toLocaleTimeString('zh-TW', { hour12: false })}`
      : '每 2.5 秒自動刷新';

    const curMargin = calcOrderMargin();
    const fmCur = calcFeeMeta(curMargin, cfg.leverage, cfg.tpPct, cfg.slPct);
    const notional = fmCur.notional;
    const estFeeOpen = fmCur.openFee;
    const estFeeRound = fmCur.roundTripFee;
    const feePctOfMargin = fmCur.breakEvenRoi;
    const estLiqDist = calcEstLiqPct(cfg.leverage);
    const posFeeMeta = pos ? calcFeeMeta(pos.margin, pos.leverage) : null;
    const posFeeStatus = (pos && posStats && posFeeMeta) ? evalFeeStatus(posStats.pnl, posStats.roiPct, posFeeMeta) : null;
    const posBePrice = pos ? calcBreakEvenPrice(pos.entryPrice, pos.side) : 0;
    const overBal = (!cfg.dryRun && ex.balance != null && curMargin > ex.balance);

    const statusBadge = ex.running
      ? `<span class="hub-tag exact">${cfg.dryRun ? '模擬監控中' : '實盤運行中'}</span>`
      : ex.entering
        ? '<span class="hub-tag near">自動進入中…</span>'
        : ex.inExchange
          ? '<span class="hub-tag">已在交易所</span>'
          : ex.hasDepositModal
            ? '<span class="hub-tag near">帶入資金視窗</span>'
            : '<span class="hub-tag none">未在交易所</span>';

    const otherRealPositions = ex.realPositions.filter(p => p.symbol !== sym);
    const busyAttr = (ex.busy || ex.entering) ? 'disabled' : '';

    el.innerHTML = `
      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
          <div style="display:flex;align-items:center;gap:6px">
            <strong>${escapeHtml(sym || (ex.entering ? '正在進入交易所…' : '尚未連線交易所'))}</strong>
            ${statusBadge}
          </div>
          <div style="display:flex;gap:6px">
            <button type="button" class="hub-btn-sm" data-ex-act="refresh" ${busyAttr}>刷新</button>
            ${ex.inExchange ? '' : `<button type="button" class="hub-btn-sm active" data-ex-act="enter" ${busyAttr}>${ex.entering ? '進入中…' : '一鍵進入'}</button>`}
          </div>
        </div>
        <div style="display:flex;align-items:baseline;justify-content:space-between">
          <div>
            <span class="hub-ex-price" data-ex-live="price">${ex.price != null ? formatNumber(ex.price) : '—'}</span>
            <span data-ex-live="change" style="font-size:12px;margin-left:6px;font-weight:700;color:${/[▲+]/.test(ex.changeText) ? 'var(--success)' : /[▼−-]/.test(ex.changeText) ? 'var(--danger)' : 'var(--muted)'}">${escapeHtml(ex.changeText)}</span>
            <div data-ex-live="updated" style="font-size:10.5px;color:var(--muted);margin-top:2px">${escapeHtml(updatedTxt)}（自動 2.5s）</div>
          </div>
          <div style="text-align:right;font-size:11px;color:var(--muted)">
            可用餘額<br><strong data-ex-live="balance" style="color:var(--text);font-size:13px">${ex.balance != null ? formatCompactPrice(ex.balance) : '—'}</strong>
          </div>
        </div>
        ${ex.availableSymbols.length ? `
          <div class="hub-chips" style="margin-top:8px" data-ex-syms>
            ${ex.availableSymbols.map(s => {
              const hasPos = settings.ex.dryRun
                ? !!ex.simPositions[s.code]
                : ex.realPositions.some(p => p.symbol === s.code);
              return `<button type="button" class="hub-chip${sym === s.code ? ' active' : ''}" data-sym="${escapeHtml(s.code)}" ${(ex.running || ex.busy) ? 'disabled' : ''}>${escapeHtml(s.code.replace(/USDT$/i, ''))}${hasPos ? ' ●' : ''}</button>`;
            }).join('')}
          </div>
        ` : ''}
      </div>

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <span class="hub-section-title">執行模式</span>
          <span style="font-size:11px" class="${dailyPnl > 0 ? 'hub-pnl-pos' : dailyPnl < 0 ? 'hub-pnl-neg' : ''}">本日${cfg.dryRun ? '模擬' : '實盤'}損益：<strong>${dailyPnl >= 0 ? '+' : ''}${formatCompactPrice(dailyPnl)}</strong></span>
        </div>
        <div class="hub-seg" data-ex-mode>
          <button type="button" data-dry="1" class="${cfg.dryRun ? 'active' : ''}" ${busyAttr}>模擬演練（不扣幣）</button>
          <button type="button" data-dry="0" class="${!cfg.dryRun ? 'active' : ''}" ${busyAttr}>實盤執行（自動下單）</button>
        </div>
      </div>

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px">
          <span class="hub-section-title">${ticker ? `${escapeHtml(ticker)} 倉位設定與下單` : '倉位設定與下單'}</span>
          <div style="display:flex;align-items:center;gap:5px">
            ${ex.orderBadge ? `<span class="hub-tag">訂單 ${ex.orderBadge}</span>` : ''}
            ${ex.realPosCount ? `<span class="hub-tag near">持倉 ${ex.realPosCount} 筆</span>` : '<span class="hub-tag">空手</span>'}
            ${ex.realPosCount ? `<button type="button" class="hub-btn-sm danger" data-ex-act="close-all" ${busyAttr}>一鍵全平</button>` : ''}
          </div>
        </div>

        <div style="background:var(--surface-2);border-radius:11px;padding:9px 10px;margin-bottom:9px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
            <span style="font-size:11px;font-weight:700;color:var(--muted)">槓桿倍數（直接套用至下單）</span>
            <button type="button" class="hub-btn-sm ${cfg.syncNativeTpSl ? 'active' : ''}" style="padding:3px 8px;font-size:10.5px" data-ex-native-tpsl>${cfg.syncNativeTpSl ? '原生止盈止損：開' : '原生止盈止損：關'}</button>
          </div>
          <div class="hub-chips" style="margin-top:0;margin-bottom:8px" data-ex-lev>
            ${EX_LEVERAGES.map(l => `<button type="button" class="hub-chip${cfg.leverage === l ? ' active' : ''}" style="${l >= 50 && cfg.leverage !== l ? 'border-color:var(--danger);color:var(--danger)' : ''}" data-lev="${l}">${l}x</button>`).join('')}
          </div>

          <div class="hub-form-grid" style="margin-top:0">
            <div class="hub-field">
              <label>本金模式</label>
              <select data-ex-sel="marginMode">
                <option value="fixed" ${cfg.marginMode === 'fixed' ? 'selected' : ''}>固定楓幣</option>
                <option value="pct" ${cfg.marginMode === 'pct' ? 'selected' : ''}>可用比例 (%)</option>
              </select>
            </div>
            <div class="hub-field">
              <label>${cfg.marginMode === 'pct' ? '投入比例 (%)' : '投入本金 (楓幣)'}</label>
              ${cfg.marginMode === 'pct'
                ? `<input type="number" min="1" max="100" data-ex-num="marginPct" value="${cfg.marginPct}" />`
                : `<input type="number" min="10000" step="100000" data-ex-num="marginFixed" value="${cfg.marginFixed}" />`}
            </div>
          </div>

          <div class="hub-chips" style="margin-top:6px;margin-bottom:6px" data-ex-pct-quick>
            ${[10, 20, 30, 50].map(p => `<button type="button" class="hub-chip${cfg.marginMode === 'pct' && Number(cfg.marginPct) === p ? ' active' : ''}" data-pct="${p}">可用 ${p}%</button>`).join('')}
          </div>

          <div class="hub-form-grid" style="margin-top:4px">
            <div class="hub-field"><label>止盈 ROI % (0不設)</label><input type="number" min="0" step="5" data-ex-num="tpPct" value="${cfg.tpPct}" /></div>
            <div class="hub-field"><label>止損 ROI % (0不設)</label><input type="number" min="0" step="5" data-ex-num="slPct" value="${cfg.slPct}" /></div>
          </div>

          <div data-ex-preview style="margin-top:8px;padding-top:7px;border-top:1px dashed var(--border);font-size:11px;line-height:1.65">
            <div>
              本次投入：<strong style="color:${overBal ? 'var(--danger)' : 'var(--accent)'}">${formatNumber(curMargin)} 楓幣</strong>${overBal ? ' (超過餘額!)' : ''}
              ｜總額 ${formatCompactPrice(notional)}${cfg.leverage === 75 ? ' <span class="hub-tag near">點✎輸入75</span>' : ''}
            </div>
            <div style="color:var(--muted)">
              開倉費 ~${formatCompactPrice(estFeeOpen)}｜來回總費 <strong style="color:var(--text)">~${formatCompactPrice(estFeeRound)}</strong>（${feePctOfMargin}%本金）｜爆倉 ~±${estLiqDist}%
            </div>
            <div>
              回本門檻：<strong style="color:var(--warn)">+${fmCur.breakEvenRoi}%</strong>（±0.10%價差）｜建議平倉 <strong class="hub-pnl-pos">≥ +${fmCur.suggestMinTpRoi}%</strong>（淨約 +${fmCur.suggestNetRoi}%）
            </div>
            <div>
              ${cfg.tpPct > 0
                ? (fmCur.tpBelowFee
                  ? `<span class="hub-pnl-neg">⚠️ 止盈 +${cfg.tpPct}% 低於手續費（實虧 -${formatCompactPrice(Math.abs(fmCur.netTpProfit))}）</span>`
                  : `<span class="hub-pnl-pos">止盈淨賺 ~+${formatCompactPrice(fmCur.netTpProfit)}（淨+${fmCur.netTpRoi}%）</span>`)
                : '<span style="color:var(--muted)">止盈：關</span>'}
              <span style="color:var(--muted)"> ｜ </span>
              ${cfg.slPct > 0 ? `<span class="hub-pnl-neg">含費止損 ~-${formatCompactPrice(fmCur.netSlLoss)}</span>` : '<span style="color:var(--danger)">止損：無（爆倉歸零）</span>'}
            </div>
          </div>
        </div>

        <div data-ex-live="possum" style="font-size:11.5px;margin-bottom:8px;color:${ex.realPosSum.includes('+') ? 'var(--success)' : /[−-]/.test(ex.realPosSum) ? 'var(--danger)' : 'var(--muted)'}">${ex.realPosSum ? `交易所即時：<strong>${escapeHtml(ex.realPosSum)}</strong>` : ''}</div>

        ${pos ? `
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
            <div>
              <span class="hub-tag ${pos.side === 'long' ? 'exact' : 'none'}">${escapeHtml(ticker)} ${pos.side === 'long' ? '多單' : '空單'} ${pos.leverage}x</span>
              <span class="hub-tag">${pos.simulated ? '模擬' : '實盤'}</span>
            </div>
            <button type="button" class="hub-btn-sm danger" data-ex-act="close" ${busyAttr}>${ex.busy ? '處理中…' : `平倉 ${escapeHtml(ticker)}`}</button>
          </div>
          <div style="font-size:12px;display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:6px">
            <div>開倉價：<strong>${formatNumber(pos.entryPrice)}</strong></div>
            <div>保證金：<strong>${formatCompactPrice(pos.margin)}</strong></div>
            <div>帳面損益：<strong data-ex-live="cur-pnl" class="${posStats.pnl >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg'}">${posStats.pnl >= 0 ? '+' : ''}${formatNumber(posStats.pnl)}</strong></div>
            <div>帳面 ROI：<strong data-ex-live="cur-roi" class="${posStats.roiPct >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg'}">${posStats.roiPct >= 0 ? '+' : ''}${posStats.roiPct.toFixed(2)}%</strong></div>
          </div>
          <div style="background:var(--surface-2);border-radius:9px;padding:6px 8px;font-size:11px;line-height:1.55;margin-bottom:8px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <span>扣費後實拿：<strong data-ex-live="cur-net" class="${posFeeStatus.cls}">${posFeeStatus.netPnl >= 0 ? '+' : ''}${formatNumber(posFeeStatus.netPnl)}（${posFeeStatus.netRoiPct >= 0 ? '+' : ''}${posFeeStatus.netRoiPct.toFixed(1)}%）</strong></span>
              <span data-ex-live="cur-fee-status" class="hub-tag ${posFeeStatus.netPnl > 0 ? (posStats.roiPct >= posFeeMeta.suggestMinTpRoi ? 'exact' : 'near') : 'none'}">${escapeHtml(posFeeStatus.label)}</span>
            </div>
            <div style="color:var(--muted)">
              來回費 ~${formatCompactPrice(posFeeMeta.roundTripFee)}｜回本價 <strong>${formatExPrice(posBePrice)}</strong>（+${posFeeMeta.breakEvenRoi}%）｜建議 ≥ +${posFeeMeta.suggestMinTpRoi}% 平倉
            </div>
            ${(pos.liqPrice || pos.tpPrice || pos.slPrice) ? `<div style="color:var(--muted);font-size:10.5px;margin-top:2px">
              ${pos.liqPrice ? `強平 <strong class="hub-pnl-neg">${formatExPrice(pos.liqPrice)}</strong>` : ''}${pos.tpPrice ? `｜止盈 <strong class="hub-pnl-pos">${formatExPrice(pos.tpPrice)}</strong>` : ''}${pos.slPrice ? `｜止損 <strong class="hub-pnl-neg">${formatExPrice(pos.slPrice)}</strong>` : ''}
            </div>` : ''}
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" class="hub-btn-sm ${pos.side === 'long' ? 'active' : 'danger'}" style="flex:1;padding:8px" data-ex-act="add-same" ${busyAttr}>${ex.busy ? '下單中…' : `加倉${pos.side === 'long' ? '多單' : '空單'}（+${formatCompactPrice(curMargin)}）`}</button>
          </div>
        ` : `
          <div style="display:flex;gap:8px">
            <button type="button" class="hub-btn-sm active" style="flex:1;padding:9px;font-size:12.5px" data-ex-act="manual-long" ${busyAttr}>${ex.busy ? '下單中…' : `${cfg.dryRun ? '模擬' : ''}開多 ${cfg.leverage}x（${formatCompactPrice(curMargin)}）`}</button>
            <button type="button" class="hub-btn-sm danger" style="flex:1;padding:9px;font-size:12.5px" data-ex-act="manual-short" ${busyAttr}>${ex.busy ? '下單中…' : `${cfg.dryRun ? '模擬' : ''}開空 ${cfg.leverage}x（${formatCompactPrice(curMargin)}）`}</button>
          </div>
        `}

        ${!cfg.dryRun && otherRealPositions.length ? `
          <div class="hub-detail-list" style="margin-top:10px">
            <div style="font-size:11px;color:var(--muted);font-weight:700;margin-bottom:4px">其他幣種實盤持倉</div>
            ${otherRealPositions.map(rp => {
              const rt = rp.symbol.replace(/USDT$/i, '');
              return `
                <div class="hub-detail-row">
                  <div>
                    <strong>${escapeHtml(rt)}</strong>
                    <span class="hub-tag ${rp.side === 'long' ? 'exact' : 'none'}">${rp.side === 'long' ? '多' : '空'} ${rp.leverage}x</span>
                    ${ex.botMeta[rp.symbol]?.tag ? `<span class="hub-tag near">${escapeHtml(ex.botMeta[rp.symbol].tag)}</span>` : ''}
                    <span style="color:var(--muted);margin-left:4px">${formatCompactPrice(rp.margin)}</span>
                    ${(rp.liqPrice || rp.tpPrice || rp.slPrice) ? `<div style="font-size:10px;color:var(--muted)">${rp.liqPrice ? `強平 ${formatExPrice(rp.liqPrice)}` : ''}${rp.tpPrice ? ` · 止盈 ${formatExPrice(rp.tpPrice)}` : ''}${rp.slPrice ? ` · 止損 ${formatExPrice(rp.slPrice)}` : ''}</div>` : ''}
                    <div data-ex-live-rp="${escapeHtml(rp.symbol)}" class="${rp.pnl != null ? (rp.pnl >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg') : ''}" style="font-size:11px;font-weight:700">${escapeHtml(`${rp.pnlText || ''} ${rp.roiText || ''}`.trim())}</div>
                    ${(() => {
                      if (rp.pnl == null || rp.roiPct == null) return '';
                      const rfm = calcFeeMeta(rp.margin, rp.leverage);
                      const rfs = evalFeeStatus(rp.pnl, rp.roiPct, rfm);
                      return `<div data-ex-live-rp-net="${escapeHtml(rp.symbol)}" class="${rfs.cls}" style="font-size:10px">扣費淨 ${rfs.netPnl >= 0 ? '+' : ''}${formatCompactPrice(rfs.netPnl)}（${rfs.label}・回本+${rfm.breakEvenRoi}%）</div>`;
                    })()}
                  </div>
                  <button type="button" class="hub-btn-sm danger" data-ex-close-sym="${escapeHtml(rp.symbol)}" ${busyAttr}>平倉</button>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
      </div>


      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <div style="cursor:pointer;flex:1" data-ex-toggle-pend>
            <span class="hub-section-title">計劃委託掛單（${(() => {
              const gamePend = Math.max(0, (ex.orderBadge || 0) - (ex.realPosCount || 0));
              if (ex.pendingUpdatedAt && ex.pendingOrders.length === gamePend) return `${ex.pendingOrders.length} 張`;
              return `已同步 ${ex.pendingOrders.length}${gamePend > 0 ? `／遊戲 ${gamePend}` : ''} 張`;
            })()}）</span>
            ${pendConf.overBalance ? `<span class="hub-tag none" style="margin-left:4px">總本金超餘額!</span>` : ''}
          </div>
          <div style="display:flex;gap:5px">
            <button type="button" class="hub-btn-sm active" data-ex-act="sync-orders" ${(ex.busy || ex.syncingOrders) ? 'disabled' : ''}>${ex.syncingOrders ? '同步中…' : '同步掛單'}</button>
            <button type="button" class="hub-btn-sm" data-ex-toggle-pend>${cfg.dashPendingOpen ? '▴' : '▾'}</button>
          </div>
        </div>
        ${cfg.dashPendingOpen ? `
          <div style="margin-top:8px">
            ${ex.pendingOrders.length ? `
              <div style="font-size:11px;color:${pendConf.overBalance ? 'var(--danger)' : 'var(--muted)'};margin-bottom:6px;line-height:1.5">
                總掛單本金：<strong>${formatCompactPrice(pendConf.totalMargin)}</strong>｜預估開倉費 ~${formatCompactPrice(pendConf.totalOpenFee)}（來回約 ~${formatCompactPrice(pendConf.totalOpenFee * 2)}）
                ${pendConf.overBalance ? `<br>⚠️ 若全部同時觸發，將超過目前可用餘額 <strong>${formatCompactPrice(ex.balance)}</strong>，建議先評估撤掉重複或高本金掛單。` : ''}
              </div>
              <div class="hub-detail-list" style="margin-top:0">
                ${ex.pendingOrders.map((po, pIdx) => {
                  const warns = pendConf.warningsByIdx[pIdx] || [];
                  return `
                    <div class="hub-detail-row" style="align-items:flex-start">
                      <div style="min-width:0;flex:1">
                        <div>
                          <strong>${escapeHtml(po.ticker)}</strong>
                          <span class="hub-tag ${po.side === 'long' ? 'exact' : 'none'}">計劃${po.side === 'long' ? '開多' : '開空'} ${po.leverage}x</span>
                          <span style="color:var(--muted);margin-left:3px">${escapeHtml(po.triggerDir)} <strong>${formatExPrice(po.triggerPrice)}</strong></span>
                        </div>
                        <div style="font-size:10.5px;color:var(--muted);margin-top:2px">
                          本金 ${formatCompactPrice(po.margin)}｜開倉費 ~${formatCompactPrice(po.fee)}${po.tpPrice || po.slPrice ? `｜TP ${po.tpPrice ? formatExPrice(po.tpPrice) : '—'} / SL ${po.slPrice ? formatExPrice(po.slPrice) : '—'}` : ''}
                        </div>
                        ${warns.length ? `<div style="font-size:10px;color:var(--warn);margin-top:2px">⚠️ ${escapeHtml(warns.join('・'))}</div>` : ''}
                      </div>
                      <button type="button" class="hub-btn-sm danger" data-ex-cancel-pend="${pIdx}" ${(ex.busy || ex.syncingOrders) ? 'disabled' : ''}>撤單</button>
                    </div>
                  `;
                }).join('')}
              </div>
              ${ex.pendingUpdatedAt ? `<div style="font-size:10px;color:var(--muted);margin-top:5px;text-align:right">上次同步 ${new Date(ex.pendingUpdatedAt).toLocaleTimeString('zh-TW', { hour12: false })}</div>` : ''}
            ` : `
              <div style="font-size:11px;color:var(--muted);line-height:1.5">
                ${ex.pendingUpdatedAt ? '目前沒有掛著的計劃委託。' : '點擊右上「同步掛單」，即可一併讀回遊戲內的計劃委託、持倉強平價與實盤歷史手續費（也可手動打開遊戲「訂單」分頁自動辨識）。'}
              </div>
            `}
          </div>
        ` : ''}
      </div>

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;cursor:pointer" data-ex-toggle-strat>
          <div>
            <span class="hub-section-title">自動交易策略進階設定</span>
            <div style="font-size:11px;color:var(--muted);margin-top:2px">
              ${escapeHtml(stratName)}・${dirLabelShort}・冷卻 ${cfg.cooldownSec}s・熔斷 ${formatCompactPrice(cfg.maxDailyLoss)}
              ${cfg.strategy === 'ma' ? (cfg.maSource === 'kline'
                ? (maKInfo && maKInfo.lastShort != null ? `（${cfg.maTf} ${maKInfo.lastShort.toFixed(1)} / ${maKInfo.lastLong.toFixed(1)}）` : `（${cfg.maTf} 真K線）`)
                : (ex.priceHistory.length ? `（已採樣 ${ex.priceHistory.length}/${cfg.maLong}${shortMa != null && longMa != null ? `，MA${cfg.maShort}=${shortMa.toFixed(1)}/MA${cfg.maLong}=${longMa.toFixed(1)}` : ''}）` : '')) : ''}
            </div>
          </div>
          <button type="button" class="hub-btn-sm">${cfg.dashStratOpen ? '收起 ▴' : '展開 ▾'}</button>
        </div>

        ${cfg.dashStratOpen ? `
          <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border)">
            <div class="hub-seg" data-ex-strat>
              <button type="button" data-val="ma" class="${cfg.strategy === 'ma' ? 'active' : ''}">均線趨勢</button>
              <button type="button" data-val="price" class="${cfg.strategy === 'price' ? 'active' : ''}">目標價觸發</button>
              <button type="button" data-val="grid" class="${cfg.strategy === 'grid' ? 'active' : ''}">網格區間</button>
            </div>

            ${cfg.strategy === 'ma' ? `
              <div class="hub-form-grid">
                <div class="hub-field">
                  <label>均線資料來源</label>
                  <select data-ex-sel="maSource">
                    <option value="kline" ${cfg.maSource === 'kline' ? 'selected' : ''}>真實 K 線（推薦）</option>
                    <option value="tick" ${cfg.maSource === 'tick' ? 'selected' : ''}>即時輪詢價</option>
                  </select>
                </div>
                <div class="hub-field">
                  <label>K 線週期（真實 K 線）</label>
                  <select data-ex-sel="maTf" ${cfg.maSource === 'kline' ? '' : 'disabled'}>
                    <option value="1m" ${cfg.maTf === '1m' ? 'selected' : ''}>1 分鐘</option>
                    <option value="5m" ${cfg.maTf === '5m' ? 'selected' : ''}>5 分鐘（推薦）</option>
                    <option value="15m" ${cfg.maTf === '15m' ? 'selected' : ''}>15 分鐘</option>
                  </select>
                </div>
              </div>
              <div class="hub-form-grid">
                <div class="hub-field"><label>${cfg.maSource === 'kline' ? '短均線（K棒根數）' : '短均線（採樣筆數）'}</label><input type="number" min="2" max="100" data-ex-num="maShort" value="${cfg.maShort}" /></div>
                <div class="hub-field"><label>${cfg.maSource === 'kline' ? '長均線（K棒根數）' : '長均線（採樣筆數）'}</label><input type="number" min="4" max="250" data-ex-num="maLong" value="${cfg.maLong}" /></div>
              </div>
              <div style="font-size:11px;color:var(--muted);margin-top:5px">真實 K 線採「已收盤」K 棒計算，避免短線插針洗盤狂付手續費。</div>
            ` : cfg.strategy === 'price' ? `
              <div class="hub-form-grid">
                <div class="hub-field"><label>開多觸發價（≤ 此價，0關）</label><input type="number" step="0.1" min="0" data-ex-num="longTrigger" value="${cfg.longTrigger}" /></div>
                <div class="hub-field"><label>開空觸發價（≥ 此價，0關）</label><input type="number" step="0.1" min="0" data-ex-num="shortTrigger" value="${cfg.shortTrigger}" /></div>
              </div>
              ${ex.price ? `<button type="button" class="hub-btn-sm" style="margin-top:6px" data-ex-fill="price">依現價 (${ex.price}) 自動填 ±1% 觸發價</button>` : ''}
            ` : `
              <div class="hub-form-grid">
                <div class="hub-field"><label>網格下限價</label><input type="number" step="0.1" min="0" data-ex-num="gridLow" value="${cfg.gridLow}" /></div>
                <div class="hub-field"><label>網格上限價</label><input type="number" step="0.1" min="0" data-ex-num="gridHigh" value="${cfg.gridHigh}" /></div>
                <div class="hub-field"><label>網格格數（2~30）</label><input type="number" min="2" max="30" data-ex-num="gridCount" value="${cfg.gridCount}" /></div>
              </div>
              ${ex.price ? `<button type="button" class="hub-btn-sm" style="margin-top:6px" data-ex-fill="grid">依現價 (${ex.price}) 自動填 ±3% 區間</button>` : ''}
            `}

            <div class="hub-field" style="margin-top:8px">
              <label>自動交易允許方向</label>
              <div class="hub-seg" data-ex-dir>
                <button type="button" data-val="both" class="${cfg.directionMode === 'both' ? 'active' : ''}">多空雙向</button>
                <button type="button" data-val="long" class="${cfg.directionMode === 'long' ? 'active' : ''}">僅做多</button>
                <button type="button" data-val="short" class="${cfg.directionMode === 'short' ? 'active' : ''}">僅做空</button>
              </div>
            </div>

            <div class="hub-form-grid">
              <div class="hub-field"><label>移動止盈回撤 % (0關)</label><input type="number" min="0" step="1" data-ex-num="trailingPct" value="${cfg.trailingPct}" /></div>
              <div class="hub-field"><label>開平倉冷卻 (秒)</label><input type="number" min="0" step="1" data-ex-num="cooldownSec" value="${cfg.cooldownSec}" /></div>
              <div class="hub-field"><label>單日虧損熔斷 (楓幣)</label><input type="number" min="0" step="1000000" data-ex-num="maxDailyLoss" value="${cfg.maxDailyLoss}" /></div>
              <div class="hub-field"><label>行情監控頻率 (秒)</label><input type="number" min="1" max="30" data-ex-num="pollSec" value="${cfg.pollSec}" /></div>
            </div>
            <div style="font-size:10.5px;color:var(--muted);margin-top:6px">
              以上設定專供點擊底部「開始自動交易」時使用；手動開多／開空直接吃上方本金、槓桿與止盈止損。
            </div>
          </div>
        ` : ''}
      </div>
    `;

    el.querySelectorAll('[data-ex-syms] button').forEach(btn => {
      btn.addEventListener('click', () => switchExchangeSymbol(btn.dataset.sym));
    });
    el.querySelector('[data-ex-act="close-all"]')?.addEventListener('click', () => executeRealCloseAllManual());
    el.querySelector('[data-ex-act="sync-orders"]')?.addEventListener('click', () => syncOrdersFromDrawer());
    el.querySelectorAll('[data-ex-toggle-pend]').forEach(node => {
      node.addEventListener('click', () => {
        settings.ex.dashPendingOpen = !settings.ex.dashPendingOpen;
        saveSettings();
        renderExchangeDash();
      });
    });
    el.querySelectorAll('[data-ex-cancel-pend]').forEach(btn => {
      btn.addEventListener('click', () => {
        const po = state.ex.pendingOrders[Number(btn.dataset.exCancelPend)];
        if (po) cancelPendingOrder(po);
      });
    });
    el.querySelector('[data-ex-act="enter"]')?.addEventListener('click', () => enterExchange());
    el.querySelector('[data-ex-act="refresh"]').addEventListener('click', () => {
      readExchangeSnapshot();
      renderExchangeDash();
      setStatus(state.ex.inExchange ? `已更新行情：${state.ex.symbol} ${state.ex.price ?? ''}` : '目前未在交易所畫面');
    });

    el.querySelectorAll('[data-ex-mode] button').forEach(btn => {
      btn.addEventListener('click', () => {
        const wantDry = btn.dataset.dry === '1';
        if (wantDry === settings.ex.dryRun) return;
        if (!wantDry && !window.confirm('切換為「實盤執行」後，啟動自動交易或點手動下單將實際操作交易所。確定切換嗎？')) return;
        if (state.ex.running) stopExBot();
        settings.ex.dryRun = wantDry;
        saveSettings();
        readExchangeSnapshot();
        renderExchangeDash();
        updateFooterUI();
      });
    });

    el.querySelector('[data-ex-native-tpsl]')?.addEventListener('click', () => {
      settings.ex.syncNativeTpSl = !settings.ex.syncNativeTpSl;
      saveSettings();
      renderExchangeDash();
    });
    el.querySelectorAll('[data-ex-lev] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.leverage = Number(b.dataset.lev);
        saveSettings();
        renderExchangeDash();
      });
    });
    el.querySelectorAll('[data-ex-pct-quick] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.marginMode = 'pct';
        settings.ex.marginPct = Number(b.dataset.pct);
        saveSettings();
        renderExchangeDash();
      });
    });
    el.querySelectorAll('[data-ex-sel]').forEach(sel => {
      sel.addEventListener('change', () => {
        settings.ex[sel.dataset.exSel] = sel.value;
        saveSettings();
        renderExchangeDash();
      });
    });
    el.querySelectorAll('[data-ex-num]').forEach(inp => {
      inp.addEventListener('change', () => {
        const key = inp.dataset.exNum;
        let val = parseFloat(inp.value);
        if (!Number.isFinite(val) || val < 0) val = 0;
        if (key === 'maShort' && val < 2) val = 2;
        if (key === 'maLong' && val <= settings.ex.maShort) val = settings.ex.maShort + 2;
        if (key === 'pollSec' && val < 1) val = 1;
        if (key === 'gridCount' && val < 2) val = 2;
        if (key === 'marginPct') val = Math.max(1, Math.min(100, val));
        settings.ex[key] = val;
        saveSettings();
        renderExchangeDash();
      });
    });

    el.querySelector('[data-ex-toggle-strat]')?.addEventListener('click', () => {
      settings.ex.dashStratOpen = !settings.ex.dashStratOpen;
      saveSettings();
      renderExchangeDash();
    });
    el.querySelectorAll('[data-ex-strat] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.strategy = b.dataset.val;
        saveSettings();
        renderExchangeDash();
      });
    });
    el.querySelectorAll('[data-ex-dir] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.directionMode = b.dataset.val;
        saveSettings();
        renderExchangeDash();
      });
    });
    el.querySelector('[data-ex-fill="price"]')?.addEventListener('click', () => {
      if (!state.ex.price) return;
      settings.ex.longTrigger = Number((state.ex.price * 0.99).toFixed(1));
      settings.ex.shortTrigger = Number((state.ex.price * 1.01).toFixed(1));
      saveSettings();
      renderExchangeDash();
    });
    el.querySelector('[data-ex-fill="grid"]')?.addEventListener('click', () => {
      if (!state.ex.price) return;
      settings.ex.gridLow = Number((state.ex.price * 0.97).toFixed(1));
      settings.ex.gridHigh = Number((state.ex.price * 1.03).toFixed(1));
      saveSettings();
      renderExchangeDash();
    });

    el.querySelector('[data-ex-act="close"]')?.addEventListener('click', () => {
      const cur = getActivePosition(state.ex.symbol);
      if (!cur) return;
      if (!cur.simulated && !window.confirm(`確認立即實盤平倉 ${state.ex.symbol}？`)) return;
      closeExPosition('手動平倉', state.ex.symbol, true);
    });
    const buildManualConfirm = (actionTitle, m) => {
      const fm = calcFeeMeta(m, settings.ex.leverage, settings.ex.tpPct, settings.ex.slPct);
      const levNote = settings.ex.leverage === 75 ? `\n※ 遊戲無預設 75x 晶片，將點「✎」嘗試輸入 75。` : '';
      return `${actionTitle}\n\n` +
        `• 本金：${formatNumber(m)} 楓幣 ｜ 槓桿：${settings.ex.leverage}x\n` +
        `• 預估手續費：開倉 ~${formatNumber(fm.openFee)} ／ 來回 ~${formatNumber(fm.roundTripFee)}（${fm.breakEvenRoi}%本金）\n` +
        `• 回本與建議：帳面 ≥ +${fm.breakEvenRoi}% 打平｜建議 ≥ +${fm.suggestMinTpRoi}% 平倉才算賺\n` +
        `• 止盈 / 止損：${settings.ex.tpPct > 0 ? `+${settings.ex.tpPct}%（淨約 +${formatNumber(fm.netTpProfit)}）` : '關'} / ${settings.ex.slPct > 0 ? `-${settings.ex.slPct}%（含費 -${formatNumber(fm.netSlLoss)}）` : '關'}${levNote}`;
    };
    el.querySelector('[data-ex-act="add-same"]')?.addEventListener('click', () => {
      const cur = getActivePosition(state.ex.symbol);
      if (!cur) return;
      readExchangeSnapshot();
      const dirTxt = cur.side === 'long' ? '多單' : '空單';
      const m = calcOrderMargin();
      if (!settings.ex.dryRun && !window.confirm(buildManualConfirm(`確認實盤加倉 ${state.ex.symbol} ${dirTxt}？`, m))) return;
      openExPosition(cur.side, `手動加倉${dirTxt}`, true);
    });
    el.querySelector('[data-ex-act="manual-long"]')?.addEventListener('click', () => {
      readExchangeSnapshot();
      const m = calcOrderMargin();
      if (!settings.ex.dryRun && !window.confirm(buildManualConfirm(`確認手動實盤開多 ${state.ex.symbol}？`, m))) return;
      openExPosition('long', '手動開多', true);
    });
    el.querySelector('[data-ex-act="manual-short"]')?.addEventListener('click', () => {
      readExchangeSnapshot();
      const m = calcOrderMargin();
      if (!settings.ex.dryRun && !window.confirm(buildManualConfirm(`確認手動實盤開空 ${state.ex.symbol}？`, m))) return;
      openExPosition('short', '手動開空', true);
    });
    el.querySelectorAll('[data-ex-close-sym]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.exCloseSym;
        if (!window.confirm(`確認立即實盤平倉 ${target}？`)) return;
        closeExPosition('手動平倉', target, true);
      });
    });
  }

  function renderExchangeAnalysis() {
    const el = dom.views.ex_analysis;
    if (!el) return;
    const cfg = settings.ex;
    const an = state.ex.analysis;
    const hasKey = !!(cfg.geminiApiKey || '').trim();
    const balNow = state.ex.balance != null ? state.ex.balance : an.balanceSnapshot;
    const busyAttr = (an.loading || an.aiLoading || state.ex.busy) ? 'disabled' : '';
    const subTab = cfg.analysisSubTab || 'spot';

    const posMap = an.macro.positioningMap || {};
    const btcPos = posMap.BTCUSDT || null;
    const macroBarHtml = (an.macro.fngValue != null || an.macro.avgFundingPct != null || btcPos) ? `
      <div class="hub-card" style="padding:9px 11px;display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11.5px">
        <div>
          <span style="color:var(--muted)">市場情緒（恐慌貪婪）</span><br>
          <strong style="color:${an.macro.fngValue != null && an.macro.fngValue <= 30 ? 'var(--danger)' : an.macro.fngValue != null && an.macro.fngValue >= 70 ? 'var(--success)' : 'var(--text)'}">
            ${an.macro.fngValue != null ? `${an.macro.fngValue} ${escapeHtml(an.macro.fngLabel)}` : '—'}
          </strong>
          ${an.macro.fngPrev != null ? `<span style="color:var(--muted);font-size:10.5px"> (昨 ${an.macro.fngPrev})</span>` : ''}
        </div>
        <div>
          <span style="color:var(--muted)">三幣平均資金費率</span><br>
          <strong>${an.macro.avgFundingPct != null ? `${an.macro.avgFundingPct >= 0 ? '+' : ''}${an.macro.avgFundingPct.toFixed(3)}%` : '—'}</strong>
          ${an.macro.fundingBias ? `<span class="hub-tag" style="margin-left:3px">${escapeHtml(an.macro.fundingBias)}</span>` : ''}
        </div>
        ${btcPos ? `
          <div style="grid-column:1 / -1;border-top:1px dashed var(--border);padding-top:6px;font-size:10.5px;color:var(--muted)">
            BTC 5h持倉變化：<strong style="color:var(--text)">${btcPos.oiChangePct != null ? `${btcPos.oiChangePct >= 0 ? '+' : ''}${btcPos.oiChangePct}%` : '—'}</strong>
            ｜全球帳戶多空比：<strong style="color:var(--text)">${btcPos.lsRatio ?? '—'}</strong>${btcPos.lsRatio >= 2.0 ? '（散戶偏多擁擠）' : btcPos.lsRatio != null && btcPos.lsRatio <= 0.65 ? '（散戶偏空擁擠）' : ''}
          </div>
        ` : ''}
      </div>
    ` : '';

    const spotHtml = an.items.length ? `
      <div class="hub-kpi-grid">
        <div class="hub-kpi"><strong>${formatCompactPrice(an.balanceSnapshot)}</strong><span>分析時可用餘額</span></div>
        <div class="hub-kpi accent"><strong>${formatCompactPrice(an.totalAllocated)}</strong><span>建議總投入</span></div>
        <div class="hub-kpi"><strong>${formatCompactPrice(an.reserveCash)}</strong><span>保留備用金</span></div>
      </div>

      <div class="hub-section-bar" style="margin-top:4px">
        <span class="hub-section-title">三幣即時建議（${escapeHtml(an.sourceLabel)}）</span>
        <button type="button" class="hub-btn-sm" data-an-act="copy-summary">複製完整摘要</button>
      </div>
      <div style="font-size:10.5px;color:var(--muted);margin:-4px 2px 8px;line-height:1.45">
        評分統一為 <strong>0～100</strong>：越接近 <strong>100</strong> 越建議操作（買多／買空皆同），越接近 <strong>0</strong> 越不建議／觀望。
      </div>

      <div data-an-cards>
        ${an.items.map((it, idx) => {
          const actTagCls = it.action === 'long' ? 'exact' : it.action === 'short' ? 'none' : 'near';
          const scoreTagCls = it.score >= 65 ? 'exact' : it.score >= 50 ? 'near' : '';
          const showTech = !!an.expandedTech[it.symbol];
          return `
            <div class="hub-card" style="border-left:3px solid ${it.action === 'long' ? 'var(--success)' : it.action === 'short' ? 'var(--danger)' : 'var(--warn)'}">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
                <div style="display:flex;align-items:center;gap:6px">
                  <strong style="font-size:14.5px">${escapeHtml(it.ticker)}</strong>
                  <span class="hub-tag ${actTagCls}">${escapeHtml(it.actionLabel)}</span>
                  <span class="hub-tag ${scoreTagCls}">推薦 ${it.score}分</span>
                </div>
                <div style="text-align:right;font-size:12px;font-weight:800">
                  ${formatExPrice(it.price)}
                  <span style="font-size:10.5px;margin-left:3px;color:${it.change24h >= 0 ? 'var(--success)' : 'var(--danger)'}">${it.change24h >= 0 ? '+' : ''}${it.change24h.toFixed(2)}%</span>
                </div>
              </div>

              <div style="font-size:11.5px;color:var(--text);margin-bottom:8px;line-height:1.5">
                ${it.reasonLines.map(r => `• ${escapeHtml(r)}`).join('<br>')}
              </div>

              ${it.action !== 'wait' ? (() => {
                const fm = calcFeeMeta(it.margin || 0, it.leverage, it.tpPct, it.slPct);
                return `
                  <div style="background:var(--surface-2);border-radius:10px;padding:8px 10px;font-size:11.5px;margin-bottom:8px;display:grid;grid-template-columns:1fr 1fr;gap:6px">
                    <div>
                      <span style="color:var(--muted)">建議投入本金</span><br>
                      <strong style="font-size:13px;color:var(--accent)">${it.margin >= 10000 ? `${formatNumber(it.margin)} 楓幣` : '餘額不足/待進入'}</strong>
                      ${it.marginPct ? `<span style="color:var(--muted);font-size:10.5px"> (${it.marginPct}%)</span>` : ''}
                    </div>
                    <div>
                      <span style="color:var(--muted)">建議方向與槓桿</span><br>
                      <strong style="font-size:13px;color:${it.action === 'long' ? 'var(--success)' : 'var(--danger)'}">${it.action === 'long' ? '買多（看漲）' : '買空（看跌）'} ${it.leverage}x</strong>
                      ${it.levReason ? `<div style="font-size:10px;color:var(--muted)">${escapeHtml(it.levReason)}</div>` : ''}
                    </div>
                    <div>
                      <span style="color:var(--muted)">建議止盈 (TP)</span><br>
                      <strong class="hub-pnl-pos">+${it.tpPct}%</strong>
                      <span style="color:var(--muted);font-size:10.5px"> 約 ${formatExPrice(it.tpPrice)}</span>
                      ${it.margin >= 10000 ? `<div style="font-size:10.5px;color:var(--success)">淨賺約 +${formatCompactPrice(fm.netTpProfit)}（淨+${fm.netTpRoi}%）</div>` : ''}
                    </div>
                    <div>
                      <span style="color:var(--muted)">建議止損 (SL)</span><br>
                      <strong class="hub-pnl-neg">-${it.slPct}%</strong>
                      <span style="color:var(--muted);font-size:10.5px"> 約 ${formatExPrice(it.slPrice)}</span>
                      ${it.margin >= 10000 ? `<div style="font-size:10.5px;color:var(--danger)">含費最多虧 -${formatCompactPrice(fm.netSlLoss)}</div>` : ''}
                    </div>
                    <div style="grid-column:1 / -1;padding-top:5px;border-top:1px dashed var(--border);font-size:10.5px;color:var(--muted)">
                      來回費 ${it.margin >= 10000 ? `<strong>~${formatCompactPrice(fm.roundTripFee)}</strong>（${fm.breakEvenRoi}%）` : `${fm.breakEvenRoi}%`}｜回本門檻 <strong style="color:var(--warn)">+${fm.breakEvenRoi}%</strong>｜建議平倉 <strong class="hub-pnl-pos">≥ +${fm.suggestMinTpRoi}%</strong>
                    </div>
                  </div>
                `;
              })() : `
                <div style="background:var(--surface-2);border-radius:10px;padding:7px 10px;font-size:11.5px;color:var(--muted);margin-bottom:8px">
                  建議投入：<strong style="color:var(--text)">0 楓幣（先空手觀望）</strong>｜參考支撐 ${formatExPrice(it.supportPrice)} ／ 壓力 ${formatExPrice(it.resistPrice)}
                </div>
              `}

              ${it.existingAdvice ? `<div style="font-size:11px;color:var(--warn);margin-bottom:8px;padding:6px 8px;border-radius:8px;background:var(--warn-soft)">${escapeHtml(it.existingAdvice)}</div>` : ''}

              <div style="display:flex;gap:6px;align-items:center">
                ${it.action !== 'wait' ? `
                  <button type="button" class="hub-btn-sm" style="flex:1;padding:6px" data-an-apply="${idx}" ${busyAttr}>套用參數</button>
                  <button type="button" class="hub-btn-sm ${it.action === 'long' ? 'active' : 'danger'}" style="flex:1.4;padding:6px" data-an-order="${idx}" ${busyAttr}>${it.action === 'long' ? '依建議買多' : '依建議買空'}</button>
                ` : ''}
                <button type="button" class="hub-btn-sm" style="margin-left:auto" data-an-tech="${escapeHtml(it.symbol)}">${showTech ? '收起指標 ▴' : '指標明細 ▾'}</button>
              </div>

              ${showTech ? `
                <div class="hub-detail-list" style="font-size:11px;color:var(--muted)">
                  體制：<strong>${escapeHtml(it.metrics.regimeLabel || '—')}</strong>${it.metrics.adx != null ? ` (ADX ${it.metrics.adx})` : ''}｜大週期：<strong>${escapeHtml(it.metrics.htfTrend)}</strong><br>
                  ${it.metrics.rsi != null ? `RSI(14)：<strong>${it.metrics.rsi.toFixed(1)}</strong>` : ''}
                  ${it.metrics.atrPct != null ? `｜ATR：<strong>${it.metrics.atrPct.toFixed(2)}%</strong>` : ''}
                  ${it.metrics.expectedSwingPct != null ? `｜預期振幅：<strong>${it.metrics.expectedSwingPct}%</strong>` : ''}<br>
                  ${it.metrics.obvBias ? `量能 OBV：${it.metrics.obvBias === 'up' ? '偏多' : it.metrics.obvBias === 'down' ? '偏空' : '持平'}` : ''}
                  ${it.metrics.rsiDiv ? `｜RSI背離：<strong>${it.metrics.rsiDiv === 'bull' ? '底背離↑' : '頂背離↓'}</strong>` : ''}
                  ${it.metrics.compressionLabel ? `｜${escapeHtml(it.metrics.compressionLabel)}` : ''}<br>
                  近期支撐：${formatExPrice(it.supportPrice)} ／ 近期壓力：${formatExPrice(it.resistPrice)}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    ` : `
      <div class="hub-card" style="text-align:center;padding:22px 14px">
        <strong style="display:block;font-size:14px;margin-bottom:6px">尚未產生三幣分析報告</strong>
        <div style="font-size:12px;color:var(--muted);margin-bottom:10px">
          點擊下方按鈕，一次產生 BTC / ETH / SOL 的「即時建議」與沒時間看盤專用的「推薦計畫委託」。
        </div>
        <button type="button" class="hub-btn-sm active" style="padding:8px 16px;font-size:12.5px" data-an-act="run-a" ${busyAttr}>立即產生分析與掛單建議</button>
      </div>
    `;

    const curTfLabel = cfg.analysisTimeframe === '4h' ? '4h＋1d（中線）' : cfg.analysisTimeframe === '15m' ? '15m＋1h（短線）' : '1h＋4h（波段）';
    const curRiskObj = EX_RISK_PROFILES[cfg.riskProfile] || EX_RISK_PROFILES.balanced;
    const planRankingHtml = (an.planRanking && an.planRanking.length) ? `
      <div class="hub-card" style="border-color:var(--accent)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <span class="hub-section-title" style="color:var(--accent)">資金優先投注排行（總倉上限 ≤${Math.round(curRiskObj.maxTotalPct * 100)}%）</span>
          <span class="hub-tag exact">${escapeHtml(curRiskObj.label)}・${escapeHtml(cfg.analysisTimeframe)}</span>
        </div>
        <div class="hub-kpi-grid" style="margin-bottom:8px">
          <div class="hub-kpi"><strong>${formatCompactPrice(an.balanceSnapshot)}</strong><span>分析可用餘額</span></div>
          <div class="hub-kpi accent"><strong>${formatCompactPrice(an.totalPlanAllocated)}</strong><span>首批建議總投</span></div>
          <div class="hub-kpi"><strong>${formatCompactPrice(an.planReserveCash)}</strong><span>保留現金</span></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${an.planRanking.map(r => {
            const isShort = r.side === 'short';
            const gCls = r.grade === 'S' ? 'exact' : r.grade === 'A' ? 'exact' : r.grade === 'B' ? 'near' : 'none';
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;border-radius:9px;background:var(--surface-2);border-left:3px solid ${r.inPlanBudget ? (isShort ? 'var(--danger)' : 'var(--success)') : 'var(--border)'}">
                <div style="min-width:0;flex:1">
                  <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                    <strong style="font-size:12px">#${r.rank} ${escapeHtml(r.ticker)} ${isShort ? '預約空' : '預約多'} ${r.leverage}x</strong>
                    <span class="hub-tag ${gCls}">${escapeHtml(r.grade)}・${r.planScore}分</span>
                    <span style="font-size:10.5px;color:${r.inPlanBudget ? 'var(--accent)' : 'var(--muted)'};font-weight:700">${escapeHtml(r.allocRole)}</span>
                  </div>
                  <div style="font-size:10.5px;color:var(--muted);margin-top:2px">
                    ${r.inPlanBudget ? `建議先投 <strong style="color:var(--text)">${formatCompactPrice(r.margin)}（${r.marginPct}%）</strong>` : `候補參考 ${formatCompactPrice(r.margin)}（不計入總倉）`}
                    ｜實質RR <strong style="color:var(--text)">1:${r.realRr}</strong>
                    ｜TP <strong class="hub-pnl-pos">+${r.tpRoiPct}%</strong> / SL <strong class="hub-pnl-neg">-${r.slRoiPct}%</strong>
                  </div>
                </div>
                <button type="button" class="hub-btn-sm ${r.inPlanBudget ? (isShort ? 'danger' : 'active') : ''}" style="flex:none" data-plan-fill="${r.gIdx}:${r.oIdx}" ${busyAttr}>填入</button>
              </div>
            `;
          }).join('')}
        </div>
        <div style="font-size:10.5px;color:var(--muted);margin-top:6px;line-height:1.45">
          ※ 先從 #1 首選分批掛單即可，所有「首批建議」加總不會超過 <strong>${curRiskObj.label}模式總倉上限 ${Math.round(curRiskObj.maxTotalPct * 100)}%</strong>。
        </div>
      </div>
    ` : '';

    const planHtml = an.plannedOrders.length ? `
      <div class="hub-section-bar" style="margin-top:4px">
        <span class="hub-section-title">推薦的計畫委託（${escapeHtml(curTfLabel)}）</span>
        <button type="button" class="hub-btn-sm" data-an-act="copy-summary">複製完整摘要</button>
      </div>

      ${an.planNotice ? `<div class="hub-card" style="background:var(--warn-soft);border-color:var(--warn);font-size:11.5px;line-height:1.5">${escapeHtml(an.planNotice)}</div>` : ''}

      ${planRankingHtml}

      <div style="font-size:11px;color:var(--muted);margin-bottom:8px;padding:0 2px;line-height:1.5">
        評分統一為 <strong>0～100</strong>（接近 100 越建議、接近 0 越不建議）。目前採 <strong>${escapeHtml(curTfLabel)}</strong>＋<strong>${escapeHtml(cfg.planEntryStyle === 'deep' ? '深水接針' : cfg.planEntryStyle === 'balanced' ? '標準波段' : '貼近快成交')}</strong>＋預設 <strong>${cfg.planTpMode === 'tp2' ? 'TP2 波段目標' : 'TP1 穩健鎖利'}</strong>（過夜時由遊戲伺服器執行止盈／止損）。
      </div>

      ${an.plannedOrders.map((pg, gIdx) => `
        <div class="hub-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
            <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
              <strong style="font-size:14.5px">${escapeHtml(pg.ticker)}</strong>
              <span class="hub-tag">${escapeHtml(pg.tfMode === '4h' ? '1d' : pg.tfMode === '15m' ? '1h' : '4h')} ${escapeHtml(pg.htfTrend)}</span>
              ${pg.regimeLabel ? `<span class="hub-tag ${pg.regime === 'trend' ? 'exact' : pg.regime === 'range' ? 'near' : ''}">${escapeHtml(pg.regimeLabel)}${pg.adx != null ? ` ${pg.adx}` : ''}</span>` : ''}
              ${pg.fundingRate != null ? `<span class="hub-tag">費率 ${pg.fundingRate >= 0 ? '+' : ''}${pg.fundingRate.toFixed(3)}%</span>` : ''}
            </div>
            <div style="font-size:11.5px;color:var(--muted);text-align:right;flex:none">
              現價 <strong style="color:var(--text)">${formatExPrice(pg.price)}</strong>
            </div>
          </div>
          <div style="font-size:10.5px;color:var(--muted);margin-bottom:8px">
            ${escapeHtml(pg.rangeLabel || '區間')}：${formatExPrice(pg.lowRange ?? pg.low48h)} ～ ${formatExPrice(pg.highRange ?? pg.high48h)}${pg.expectedSwingPct ? `｜預期振幅 ±${pg.expectedSwingPct}%` : ''}｜${escapeHtml(pg.rangeNote)}
          </div>

          ${pg.orders.map((o, oIdx) => {
            const isShort = o.side === 'short';
            const priCls = (o.priority === 'top' || o.priority === 'primary') ? 'exact' : o.priority === 'defensive' ? 'none' : 'near';
            const sp = o.scoreParts;
            const useTp2 = o.activeTpMode === 'tp2';
            return `
              <div style="background:var(--surface-2);border-left:3px solid ${isShort ? 'var(--danger)' : 'var(--success)'};border-radius:10px;padding:9px 10px;margin-bottom:${oIdx === 0 ? '8px' : '0'}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px">
                  <strong style="font-size:12.5px;color:${isShort ? 'var(--danger)' : 'var(--success)'}">${escapeHtml(o.title)}</strong>
                  <span class="hub-tag ${priCls}">${o.planScore != null ? `${o.planScore}分・` : ''}${escapeHtml(o.priorityLabel)}</span>
                </div>
                ${sp ? `
                  <div style="font-size:10px;color:var(--muted);margin-bottom:5px;line-height:1.4">
                    趨勢 ${sp.trend}/26・共振 ${sp.confluence}/22・可達 ${sp.distance}/20・情緒 ${sp.sentiment}/16・動能 ${sp.rrMomentum}/16${o.allocRole ? `｜<strong style="color:var(--accent)">${escapeHtml(o.allocRole)}</strong>` : ''}
                  </div>
                ` : ''}
                <div style="font-size:11px;color:var(--muted);margin-bottom:6px">
                  距現價 <strong style="color:var(--text)">${o.distPct >= 0 ? '+' : ''}${o.distPct}%</strong>${o.fillProbLabel ? `（成交率：<strong style="color:${o.fillProbLabel.startsWith('高') ? 'var(--success)' : o.fillProbLabel.startsWith('中') ? 'var(--warn)' : 'var(--danger)'}">${escapeHtml(o.fillProbLabel)}</strong>）` : ''} ｜ 槓桿 <strong style="color:var(--text)">${o.leverage}x</strong> ｜ 本金 <strong style="color:var(--accent)">${o.margin >= 10000 ? `${formatNumber(o.margin)} (${o.marginPct}%)` : '—'}</strong>
                </div>
                ${(() => {
                  const pfm = calcFeeMeta(o.margin || 0, o.leverage, o.tpRoiPct, o.slRoiPct);
                  const fm1 = calcFeeMeta(o.margin || 0, o.leverage, o.tp1RoiPct ?? o.tpRoiPct, o.slRoiPct);
                  const fm2 = calcFeeMeta(o.margin || 0, o.leverage, o.tp2RoiPct ?? o.tpRoiPct, o.slRoiPct);
                  return `
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11px;margin-bottom:5px">
                      <div style="padding:5px 6px;border-radius:7px;background:${!useTp2 ? 'var(--success-soft)' : 'transparent'};border:1px solid ${!useTp2 ? 'var(--success)' : 'var(--border)'}">
                        <span style="color:var(--muted)">TP1 穩健鎖利${!useTp2 ? '（填入預設）' : ''}</span><br>
                        <strong class="hub-pnl-pos">${formatExPrice(o.tp1Price ?? o.tpPrice)}</strong>
                        <span style="font-size:10px;color:var(--success)"> (+${o.tp1RoiPct ?? o.tpRoiPct}%)</span>
                        ${o.margin >= 10000 ? `<div style="font-size:9.5px;color:var(--success)">淨 +${formatCompactPrice(fm1.netTpProfit)}（RR 1:${o.realRr1 ?? o.realRr}）</div>` : ''}
                      </div>
                      <div style="padding:5px 6px;border-radius:7px;background:${useTp2 ? 'var(--success-soft)' : 'transparent'};border:1px solid ${useTp2 ? 'var(--success)' : 'var(--border)'}">
                        <span style="color:var(--muted)">TP2 波段目標${useTp2 ? '（填入預設）' : ''}</span><br>
                        <strong class="hub-pnl-pos">${formatExPrice(o.tp2Price ?? o.tpPrice)}</strong>
                        <span style="font-size:10px;color:var(--success)"> (+${o.tp2RoiPct ?? o.tpRoiPct}%)</span>
                        ${o.margin >= 10000 ? `<div style="font-size:9.5px;color:var(--success)">淨 +${formatCompactPrice(fm2.netTpProfit)}（RR 1:${o.realRr2 ?? o.realRr}）</div>` : ''}
                      </div>
                    </div>
                    <div style="font-size:10.5px;color:var(--muted);padding-top:4px;margin-bottom:4px;border-top:1px dashed var(--border);line-height:1.5">
                      SL：<strong class="hub-pnl-neg">${formatExPrice(o.slPrice)} (-${o.slRoiPct}%)</strong>${o.margin >= 10000 ? ` 含費虧~-${formatCompactPrice(pfm.netSlLoss)}` : ''}
                      ｜來回費 ${pfm.breakEvenRoi}%｜打平需勝率 <strong style="color:var(--text)">${o.needWinRate ?? '—'}%</strong>
                      ${o.beTriggerPrice ? `<br>保本提醒：到 <strong style="color:var(--accent)">${formatExPrice(o.beTriggerPrice)} (+${o.beTriggerRoiPct}%)</strong> 可把 SL 拉至成本 ${formatExPrice(o.bePrice)}` : ''}
                    </div>
                  `;
                })()}
                <div style="font-size:11px;color:var(--text);line-height:1.45;margin-bottom:6px">
                  ${o.reasons.map(r => `• ${escapeHtml(r)}`).join('<br>')}
                </div>
                ${o.existingWarning ? `<div style="font-size:10.5px;color:var(--warn);margin-bottom:4px">${escapeHtml(o.existingWarning)}</div>` : ''}
                ${(() => {
                  const pNote = getPendingConflictNoteForOrder(o);
                  return pNote ? `<div style="font-size:10.5px;color:var(--danger);margin-bottom:6px">${escapeHtml(pNote)}</div>` : '';
                })()}
                <div style="display:flex;gap:6px">
                  <button type="button" class="hub-btn-sm" data-plan-copy="${gIdx}:${oIdx}">複製點位</button>
                  <button type="button" class="hub-btn-sm ${isShort ? 'danger' : 'active'}" style="flex:1;padding:6px" data-plan-fill="${gIdx}:${oIdx}" ${busyAttr}>
                    ${isShort ? '填入預約買空' : '填入預約買多'}（${useTp2 ? 'TP2' : 'TP1'}）
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `).join('')}
    ` : `
      <div class="hub-card" style="text-align:center;padding:22px 14px">
        <strong style="display:block;font-size:14px;margin-bottom:6px">尚未產生推薦計畫委託</strong>
        <div style="font-size:12px;color:var(--muted);margin-bottom:10px">
          依你選的分析週期與掛單距離，直接算出「漲到哪裡預約買空、跌到哪裡預約買多」與止盈止損價格。
        </div>
        <button type="button" class="hub-btn-sm active" style="padding:8px 16px;font-size:12.5px" data-an-act="run-a" ${busyAttr}>立即產生推薦計畫委託</button>
      </div>
    `;

    el.innerHTML = `
      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
          <span class="hub-section-title">方案 A：三幣量化配置設定</span>
          <span class="hub-tag ${hasKey ? 'exact' : ''}">${hasKey ? '模式：A＋B 綜合' : '模式：方案 A（免Key）'}</span>
        </div>

        <div class="hub-field" style="margin-bottom:8px">
          <label>風險偏好（槓桿倍數）</label>
          <div class="hub-seg" data-an-risk>
            <button type="button" data-val="conservative" style="padding:6px 2px;line-height:1.25" class="${cfg.riskProfile === 'conservative' ? 'active' : ''}">保守<br><span style="font-size:9.5px;opacity:.82">≤25%・5x</span></button>
            <button type="button" data-val="balanced" style="padding:6px 2px;line-height:1.25" class="${cfg.riskProfile === 'balanced' ? 'active' : ''}">穩健<br><span style="font-size:9.5px;opacity:.82">≤40%・10x</span></button>
            <button type="button" data-val="aggressive" style="padding:6px 2px;line-height:1.25" class="${cfg.riskProfile === 'aggressive' ? 'active' : ''}">積極<br><span style="font-size:9.5px;opacity:.82">≤65%・25x</span></button>
            <button type="button" data-val="offensive" style="padding:6px 2px;line-height:1.25" class="${cfg.riskProfile === 'offensive' ? 'active' : ''}">進攻<br><span style="font-size:9.5px;opacity:.82">≤80%・50x</span></button>
          </div>
        </div>

        <div class="hub-field" style="margin-bottom:8px">
          <label>分析週期</label>
          <div class="hub-seg" data-an-tf>
            <button type="button" data-val="15m" class="${cfg.analysisTimeframe === '15m' ? 'active' : ''}">15分（短線）</button>
            <button type="button" data-val="1h" class="${cfg.analysisTimeframe === '1h' ? 'active' : ''}">1小時（波段）</button>
            <button type="button" data-val="4h" class="${cfg.analysisTimeframe === '4h' ? 'active' : ''}">4小時（中線）</button>
          </div>
          <div style="font-size:10.5px;color:var(--muted);margin-top:3px;line-height:1.35">
            看多久的走勢來判斷方向：15分適合快進快出、1小時看當天起伏、4小時適合放過夜或幾天。
          </div>
        </div>

        <div class="hub-field" style="margin-bottom:8px">
          <label>掛單距離</label>
          <div class="hub-seg" data-an-entry>
            <button type="button" data-val="close" style="padding:5px 2px;font-size:11px" class="${(cfg.planEntryStyle || 'close') === 'close' ? 'active' : ''}">貼近快買</button>
            <button type="button" data-val="balanced" style="padding:5px 2px;font-size:11px" class="${cfg.planEntryStyle === 'balanced' ? 'active' : ''}">標準</button>
            <button type="button" data-val="deep" style="padding:5px 2px;font-size:11px" class="${cfg.planEntryStyle === 'deep' ? 'active' : ''}">深水接針</button>
          </div>
          <div style="font-size:10.5px;color:var(--muted);margin-top:3px;line-height:1.35">
            等價格走到哪裡才自動買：越貼近越容易成交；選「深水」則是等大跌大漲才撿便宜。
          </div>
        </div>

        <div class="hub-field">
          <label>預設止盈目標</label>
          <div class="hub-seg" data-an-tpmode>
            <button type="button" data-val="tp1" style="padding:5px 2px;font-size:11px" class="${(cfg.planTpMode || 'tp1') === 'tp1' ? 'active' : ''}">TP1 鎖利</button>
            <button type="button" data-val="tp2" style="padding:5px 2px;font-size:11px" class="${cfg.planTpMode === 'tp2' ? 'active' : ''}">TP2 波段</button>
          </div>
          <div style="font-size:10.5px;color:var(--muted);margin-top:3px;line-height:1.35">
            賺多少自動賣出落袋：TP1 目標較近、早點賺到收手；TP2 賺較多，但比較容易中途跌回。
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:8px">
          <span>可用庫存：<strong style="color:var(--text)">${balNow ? `${formatNumber(balNow)} 楓幣` : '請先進入交易所'}</strong></span>
          <span>${an.updatedAt ? `更新 ${new Date(an.updatedAt).toLocaleTimeString('zh-TW', { hour12: false })}` : '尚未分析'}</span>
        </div>
      </div>

      ${macroBarHtml}

      <div class="hub-seg" style="margin-bottom:10px" data-an-subtab>
        <button type="button" data-sub="spot" class="${subTab === 'spot' ? 'active' : ''}">即時買賣建議</button>
        <button type="button" data-sub="plan" class="${subTab === 'plan' ? 'active' : ''}">推薦計畫委託</button>
      </div>

      ${an.error ? `<div class="hub-card" style="border-color:var(--danger);color:var(--danger);font-size:12px">${escapeHtml(an.error)}</div>` : ''}

      ${subTab === 'spot' ? spotHtml : planHtml}

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <div style="display:flex;align-items:center;gap:6px">
            <span class="hub-section-title">方案 B：Gemini AI 綜合研判</span>
            <span class="hub-tag ${hasKey ? 'exact' : ''}">${hasKey ? '已設定 Key' : '預留功能・未填 Key'}</span>
          </div>
          <button type="button" class="hub-btn-sm" data-an-act="toggle-key">${an.showKeyConfig ? '收起設定 ▴' : 'API Key 設定 ▾'}</button>
        </div>

        ${an.showKeyConfig ? `
          <div style="background:var(--surface-2);border-radius:10px;padding:9px;margin-bottom:8px">
            <div class="hub-field" style="margin-bottom:8px">
              <label>Gemini API Key（僅儲存在本機瀏覽器）</label>
              <div style="display:flex;gap:6px">
                <input type="${an.showKeyPlain ? 'text' : 'password'}" data-an-key-inp value="${escapeHtml(cfg.geminiApiKey || '')}" placeholder="選填：貼上 AIza... 金鑰" />
                <button type="button" class="hub-btn-sm" data-an-act="toggle-plain">${an.showKeyPlain ? '隱藏' : '顯示'}</button>
              </div>
            </div>
            <div class="hub-form-grid" style="margin-top:0;margin-bottom:8px">
              <div class="hub-field">
                <label>AI 模型選擇</label>
                <select data-an-model>
                  ${EX_GEMINI_MODELS.map(m => `<option value="${escapeHtml(m.id)}" ${cfg.geminiModel === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
                </select>
              </div>
              <div class="hub-field">
                <label>自動連動 A+B</label>
                <button type="button" class="hub-btn-sm ${cfg.autoRunAi ? 'active' : ''}" style="width:100%;padding:7px" data-an-act="toggle-auto-ai">${cfg.autoRunAi ? '已開啟' : '手動執行'}</button>
              </div>
            </div>
            <div style="margin-bottom:8px">
              <button type="button" class="hub-btn-sm ${cfg.geminiUseSearch ? 'active' : ''}" style="width:100%;padding:6px" data-an-act="toggle-search">
                ${cfg.geminiUseSearch ? '✓ 啟用 Google 聯網搜尋（掌握最新美股與市場新聞）' : '聯網搜尋：已關閉（僅分析方案 A 數據）'}
              </button>
            </div>
            <div style="display:flex;gap:6px">
              <button type="button" class="hub-btn-sm active" style="flex:1;padding:6px" data-an-act="save-key">儲存設定</button>
              ${hasKey ? `<button type="button" class="hub-btn-sm danger" data-an-act="clear-key">清除金鑰</button>` : ''}
            </div>
          </div>
        ` : ''}

        ${an.aiError ? `<div style="font-size:11.5px;color:var(--danger);margin-bottom:8px">${escapeHtml(an.aiError)}</div>` : ''}

        ${an.aiReport ? `
          <div style="font-size:12px;line-height:1.65;color:var(--text);background:var(--surface-2);border-radius:10px;padding:10px;margin-bottom:8px">
            ${formatAiTextHtml(an.aiReport)}
          </div>
          ${an.aiSources && an.aiSources.length ? `
            <div style="font-size:10.5px;color:var(--muted);margin-bottom:8px;line-height:1.5">
              參考來源：${an.aiSources.map(s => `<a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);text-decoration:underline;margin-right:6px">${escapeHtml(s.title)}</a>`).join('')}
            </div>
          ` : ''}
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:var(--muted)">
            <span>模型：${escapeHtml(an.aiModelUsed || cfg.geminiModel)}・${new Date(an.aiUpdatedAt).toLocaleTimeString('zh-TW', { hour12: false })}</span>
            <button type="button" class="hub-btn-sm active" data-an-act="run-b" ${busyAttr}>重新 AI 覆核</button>
          </div>
        ` : hasKey ? `
          <div style="font-size:11.5px;color:var(--muted);margin-bottom:8px">
            已設定 Gemini API Key${cfg.geminiUseSearch ? '（含聯網查美股與新聞）' : ''}。點擊下方按鈕即可對「即時建議＋推薦計畫委託」進行雙重覆核。
          </div>
          <button type="button" class="hub-btn-sm active" style="width:100%;padding:7px" data-an-act="run-b" ${busyAttr}>${an.aiLoading ? 'AI 綜合研判中…' : '立即執行 A＋B 綜合分析'}</button>
        ` : `
          <div style="font-size:11.5px;color:var(--muted);line-height:1.55">
            尚未填入 API Key，目前使用免費<strong>方案 A（多日 K 線＋情緒指數＋資金費率）</strong>。因瀏覽器跨域限制無法直抓美股報價，未來填入 Gemini API Key 後可開啟<strong>聯網搜尋</strong>直接整合美股與重大新聞做 A＋B 覆核；現在也能按上方「複製完整摘要」貼給 AI 提問。
          </div>
        `}
      </div>

      <div style="font-size:10.5px;color:var(--muted);text-align:center;padding:2px 6px 8px">
        點位與建議僅為量化輔助參考，市場波動劇烈，委託前請自行核對本金、觸發價與止損。
      </div>
    `;

    el.querySelectorAll('[data-an-subtab] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.analysisSubTab = b.dataset.sub;
        saveSettings();
        renderExchangeAnalysis();
      });
    });

    el.querySelectorAll('[data-an-risk] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.riskProfile = b.dataset.val;
        saveSettings();
        if (state.ex.analysis.items.length) runExchangeAnalysis(false);
        else renderExchangeAnalysis();
      });
    });

    el.querySelectorAll('[data-an-tf] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.analysisTimeframe = b.dataset.val;
        saveSettings();
        if (state.ex.analysis.items.length) runExchangeAnalysis(false);
        else renderExchangeAnalysis();
      });
    });

    el.querySelectorAll('[data-an-entry] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.planEntryStyle = b.dataset.val;
        saveSettings();
        if (state.ex.analysis.items.length) runExchangeAnalysis(false);
        else renderExchangeAnalysis();
      });
    });

    el.querySelectorAll('[data-an-tpmode] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.planTpMode = b.dataset.val;
        saveSettings();
        if (state.ex.analysis.items.length) runExchangeAnalysis(false);
        else renderExchangeAnalysis();
      });
    });

    el.querySelector('[data-an-act="run-a"]')?.addEventListener('click', () => runExchangeAnalysis(true));
    el.querySelector('[data-an-act="run-b"]')?.addEventListener('click', () => runPlanBAiAnalysis());
    el.querySelector('[data-an-act="toggle-key"]')?.addEventListener('click', () => {
      state.ex.analysis.showKeyConfig = !state.ex.analysis.showKeyConfig;
      renderExchangeAnalysis();
    });
    el.querySelector('[data-an-act="toggle-plain"]')?.addEventListener('click', () => {
      state.ex.analysis.showKeyPlain = !state.ex.analysis.showKeyPlain;
      renderExchangeAnalysis();
    });
    el.querySelector('[data-an-act="toggle-auto-ai"]')?.addEventListener('click', () => {
      settings.ex.autoRunAi = !settings.ex.autoRunAi;
      saveSettings();
      renderExchangeAnalysis();
      updateFooterUI();
    });
    el.querySelector('[data-an-act="toggle-search"]')?.addEventListener('click', () => {
      settings.ex.geminiUseSearch = !settings.ex.geminiUseSearch;
      saveSettings();
      renderExchangeAnalysis();
    });
    el.querySelector('[data-an-model]')?.addEventListener('change', ev => {
      settings.ex.geminiModel = ev.target.value;
      saveSettings();
    });
    el.querySelector('[data-an-act="save-key"]')?.addEventListener('click', () => {
      const inp = el.querySelector('[data-an-key-inp]');
      settings.ex.geminiApiKey = (inp?.value || '').trim();
      saveSettings();
      state.ex.analysis.showKeyConfig = false;
      state.ex.analysis.aiError = '';
      addLog(settings.ex.geminiApiKey ? '已儲存 Gemini API Key，方案 A+B 綜合分析已就緒。' : '已清空 Gemini API Key，切回純方案 A 模式。');
      setStatus(settings.ex.geminiApiKey ? '已啟用方案 A+B 模式' : '已切回純方案 A 模式');
      renderExchangeAnalysis();
      renderNav();
      updateFooterUI();
    });
    el.querySelector('[data-an-act="clear-key"]')?.addEventListener('click', () => {
      settings.ex.geminiApiKey = '';
      saveSettings();
      state.ex.analysis.aiReport = '';
      state.ex.analysis.aiSources = [];
      state.ex.analysis.aiError = '';
      addLog('已清除本機 Gemini API Key。');
      renderExchangeAnalysis();
      renderNav();
      updateFooterUI();
    });
    el.querySelector('[data-an-act="copy-summary"]')?.addEventListener('click', () => {
      const txt = buildAnalysisSummaryText();
      if (!txt) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(txt).then(() => {
          setStatus('完整分析與計畫委託摘要已複製');
          addLog('已複製三幣即時＋計畫委託分析摘要。');
        }, () => setStatus('複製失敗，請手動截圖'));
      }
    });

    el.querySelectorAll('[data-an-tech]').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.anTech;
        state.ex.analysis.expandedTech[s] = !state.ex.analysis.expandedTech[s];
        renderExchangeAnalysis();
      });
    });
    el.querySelectorAll('[data-an-apply]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyAdviceToStrategy(state.ex.analysis.items[Number(btn.dataset.anApply)]);
      });
    });
    el.querySelectorAll('[data-an-order]').forEach(btn => {
      btn.addEventListener('click', () => {
        executeAdviceOrder(state.ex.analysis.items[Number(btn.dataset.anOrder)]);
      });
    });

    el.querySelectorAll('[data-plan-copy]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [gIdx, oIdx] = btn.dataset.planCopy.split(':').map(Number);
        const o = state.ex.analysis.plannedOrders[gIdx]?.orders?.[oIdx];
        if (!o) return;
        const txt = `${o.symbol} ${o.side === 'short' ? '預約買空' : '預約買多'}｜觸發價 ${o.triggerPrice} (${o.distPct >= 0 ? '+' : ''}${o.distPct}%)｜槓桿 ${o.leverage}x｜本金 ${o.margin}｜TP1 ${o.tp1Price ?? o.tpPrice}(+${o.tp1RoiPct ?? o.tpRoiPct}%)｜TP2 ${o.tp2Price ?? o.tpPrice}(+${o.tp2RoiPct ?? o.tpRoiPct}%)｜SL ${o.slPrice}(-${o.slRoiPct}%)｜保本觸發 ${o.beTriggerPrice ?? '—'}`;
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(txt).then(() => {
            setStatus(`已複製 ${o.ticker} 計畫委託點位`);
            addLog(`已複製：${txt}`);
          });
        }
      });
    });

    el.querySelectorAll('[data-plan-fill]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [gIdx, oIdx] = btn.dataset.planFill.split(':').map(Number);
        const o = state.ex.analysis.plannedOrders[gIdx]?.orders?.[oIdx];
        if (o) fillPlannedOrderToGame(o);
      });
    });
  }

  function renderExchangeDegen() {
    const el = dom.views.ex_degen;
    if (!el) return;
    const dcfg = settings.ex.degen;
    const dg = state.ex.degen;
    const balNow = state.ex.balance != null ? state.ex.balance : dg.balanceSnapshot;
    const budget = calcDegenBudget();
    const busyAttr = (dg.loading || dg.aiLoading || state.ex.busy) ? 'disabled' : '';
    const hasKey = !!(settings.ex.geminiApiKey || '').trim();

    el.innerHTML = `
      <div class="hub-card" style="border-color:var(--danger);background:linear-gradient(135deg, var(--surface), var(--danger-soft))">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <div>
            <strong style="font-size:14.5px">🎰 賭狗專區</strong>
            <span class="hub-tag none" style="margin-left:4px">50x ～ 100x 娛樂單</span>
          </div>
          <button type="button" class="hub-btn-sm ${settings.ex.dryRun ? '' : 'danger'}" data-dg-act="toggle-dry">${settings.ex.dryRun ? '目前：模擬盤' : '目前：實盤!'}</button>
        </div>
        <div style="font-size:11px;color:var(--muted);line-height:1.5;margin-bottom:8px">
          專為想用小額娛樂金博翻倍設計，<strong>不會覆蓋「總覽」的常規策略</strong>。來回手續費約 <strong>5%(50x) / 7.5%(75x) / 10%(100x)</strong>，反向波動約 <strong>0.85%～1.8%</strong> 就會爆倉歸零；選 <strong>75x</strong> 時會自動點遊戲「✎」輸入。
        </div>

        <div class="hub-form-grid" style="margin-top:0">
          <div class="hub-field">
            <label>娛樂本金模式</label>
            <select data-dg-sel="budgetMode">
              <option value="pct" ${dcfg.budgetMode === 'pct' ? 'selected' : ''}>可用比例 (%)</option>
              <option value="fixed" ${dcfg.budgetMode === 'fixed' ? 'selected' : ''}>固定楓幣</option>
            </select>
          </div>
          <div class="hub-field">
            <label>${dcfg.budgetMode === 'pct' ? '娛樂金比例 (%)' : '固定娛樂金'}</label>
            ${dcfg.budgetMode === 'pct'
              ? `<input type="number" min="1" max="100" data-dg-num="budgetPct" value="${dcfg.budgetPct}" />`
              : `<input type="number" min="10000" step="500000" data-dg-num="budgetFixed" value="${dcfg.budgetFixed}" />`}
          </div>
        </div>

        <div class="hub-chips" style="margin-top:6px" data-dg-pcts>
          ${[3, 5, 10, 15, 20].map(p => `<button type="button" class="hub-chip${dcfg.budgetMode === 'pct' && Number(dcfg.budgetPct) === p ? ' active' : ''}" data-dpct="${p}">${p}%</button>`).join('')}
          <span style="margin-left:auto;font-size:11.5px;align-self:center">單筆：<strong style="color:var(--warn)">${budget >= 10000 ? formatCompactPrice(budget) : (balNow ? '—' : '待進交易所')}</strong></span>
        </div>

        <div class="hub-field" style="margin-top:8px">
          <label>倍率偏好</label>
          <div class="hub-seg" data-dg-lev>
            <button type="button" data-val="auto" class="${dcfg.levPref === 'auto' ? 'active' : ''}">自動</button>
            <button type="button" data-val="50" class="${Number(dcfg.levPref) === 50 ? 'active' : ''}">50x</button>
            <button type="button" data-val="75" class="${Number(dcfg.levPref) === 75 ? 'active' : ''}">75x</button>
            <button type="button" data-val="100" class="${Number(dcfg.levPref) === 100 ? 'active' : ''}">100x</button>
          </div>
        </div>

        <div class="hub-form-grid" style="margin-top:8px">
          <div class="hub-field">
            <label>目標止盈 ROI</label>
            <select data-dg-num="tpRoi">
              <option value="60" ${Number(dcfg.tpRoi) === 60 ? 'selected' : ''}>+60% 快跑單</option>
              <option value="100" ${Number(dcfg.tpRoi) === 100 ? 'selected' : ''}>+100% 翻倍單</option>
              <option value="150" ${Number(dcfg.tpRoi) === 150 ? 'selected' : ''}>+150% 大波段</option>
              <option value="200" ${Number(dcfg.tpRoi) === 200 ? 'selected' : ''}>+200% 三倍夢</option>
            </select>
          </div>
          <div class="hub-field">
            <label>爆倉／止損規則</label>
            <button type="button" class="hub-btn-sm hub-field-btn ${dcfg.noSl ? 'danger' : 'active'}" data-dg-act="toggle-nosl">
              ${dcfg.noSl ? '不設止損（爆倉歸零）' : `止損 -${dcfg.slRoi}%（留半條命）`}
            </button>
          </div>
        </div>
        ${dcfg.noSl ? '' : `
          <div class="hub-chips" style="margin-top:6px" data-dg-sl-chips>
            <span style="font-size:10.5px;color:var(--muted);align-self:center;margin-right:2px">止損檔位：</span>
            ${[25, 30, 45, 60, 75].map(s => `<button type="button" class="hub-chip${Number(dcfg.slRoi) === s ? ' active' : ''}" data-dsl="${s}">-${s}%</button>`).join('')}
          </div>
        `}
      </div>

      ${dg.error ? `<div class="hub-card" style="border-color:var(--danger);color:var(--danger);font-size:12px">${escapeHtml(dg.error)}</div>` : ''}

      ${dg.items.length ? `
        <div class="hub-section-bar" style="margin-top:2px">
          <span class="hub-section-title">短線爆發力排行（${escapeHtml(dg.sourceLabel)}）</span>
          <button type="button" class="hub-btn-sm" data-dg-act="copy">複製摘要</button>
        </div>

        ${dg.items.map((it, idx) => {
          const isTop = idx === 0;
          const isLong = it.side === 'long';
          const ms = it.marketSetup;
          const ws = it.wickSetup;
          return `
            <div class="hub-card" style="border:${isTop ? '1.5px solid var(--warn)' : '1px solid var(--border)'};border-left:3px solid ${isLong ? 'var(--success)' : 'var(--danger)'}">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px">
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                  ${isTop ? '<span class="hub-tag float">🔥 頭號賭狗標的</span>' : ''}
                  <strong style="font-size:14.5px">${escapeHtml(it.ticker)}</strong>
                  <span class="hub-tag ${isLong ? 'exact' : 'none'}">${isLong ? '買多' : '買空'} ${it.leverage}x</span>
                  <span class="hub-tag">${escapeHtml(it.modeTag)}</span>
                </div>
                <div style="font-size:11.5px;text-align:right">
                  <strong>${formatExPrice(it.price)}</strong><br>
                  <span style="font-size:10px;color:var(--warn)">${escapeHtml(it.heatLabel)} ${it.score}</span>
                </div>
              </div>

              <div style="font-size:11px;color:var(--text);line-height:1.45;margin-bottom:7px">
                ${it.reasons.map(r => `• ${escapeHtml(r)}`).join('<br>')}
              </div>

              ${(() => {
                const dfm = calcFeeMeta(budget, ms.leverage, ms.tpRoi, ms.slRoi);
                return `
                  <div style="background:var(--surface-2);border-radius:10px;padding:8px 9px;font-size:11px;margin-bottom:7px;line-height:1.6">
                    <div style="display:flex;justify-content:space-between;gap:6px">
                      <span>來回費：<strong class="hub-pnl-neg">-${dfm.breakEvenRoi}%</strong>${budget >= 10000 ? ` (~${formatCompactPrice(dfm.roundTripFee)})` : ''}</span>
                      <span>爆倉約：<strong>${formatExPrice(ms.liqPrice)}</strong> (±${ms.liqDist}%)</span>
                    </div>
                    <div style="color:var(--muted);font-size:10.5px">
                      回本門檻 <strong style="color:var(--warn)">+${dfm.breakEvenRoi}%</strong>｜建議 ≥ <strong class="hub-pnl-pos">+${dfm.suggestMinTpRoi}%</strong> 平倉才算賺（淨+${dfm.suggestNetRoi}%）
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:6px">
                      <span>止盈 <strong class="hub-pnl-pos">${formatExPrice(ms.tpPrice)} (+${ms.tpRoi}%)</strong></span>
                      <span>${budget >= 10000 ? `淨賺 <strong class="hub-pnl-pos">~+${formatCompactPrice(dfm.netTpProfit)}</strong>` : `淨報酬 <strong class="hub-pnl-pos">+${dfm.netTpRoi}%</strong>`}</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:6px">
                      <span>止損：${ms.slRoi > 0 ? `<strong class="hub-pnl-neg">${formatExPrice(ms.slPrice)} (-${ms.slRoi}%)</strong>` : '<strong class="hub-pnl-neg">無（爆倉歸零）</strong>'}</span>
                      <span>${budget >= 10000 ? `${ms.slRoi > 0 ? '含費最多虧' : '最多虧'} <strong class="hub-pnl-neg">-${formatCompactPrice(ms.slRoi > 0 ? dfm.netSlLoss : budget)}</strong>` : (ms.slRoi > 0 ? `含費 <strong class="hub-pnl-neg">-${dfm.netSlRoi}%</strong>` : '<strong class="hub-pnl-neg">-100%</strong>')}</span>
                    </div>
                  </div>
                `;
              })()}

              <div style="display:flex;gap:6px;margin-bottom:6px">
                <button type="button" class="hub-btn-sm ${isLong ? 'active' : 'danger'}" style="flex:1;padding:7px;font-size:12px" data-dg-mkt="${idx}" ${busyAttr}>
                  🎰 市價 ${it.leverage}x ${isLong ? '賭多' : '賭空'}
                </button>
              </div>
              <div style="display:flex;gap:6px;align-items:center;font-size:10.5px;color:var(--muted);padding-top:6px;border-top:1px dashed var(--border)">
                <span style="flex:1">${escapeHtml(ws.title)}<br>回本+${ws.feePct}%｜${budget >= 10000 ? `淨賺~+${formatCompactPrice(ws.estNetProfit ?? ws.estProfit)}` : `淨+${Number((ws.tpRoiPct - ws.feePct).toFixed(1))}%`}｜爆倉約 ${formatExPrice(ws.liqPrice)}</span>
                <button type="button" class="hub-btn-sm" data-dg-wick="${idx}" ${busyAttr}>埋伏掛單</button>
              </div>
            </div>
          `;
        }).join('')}
      ` : `
        <div class="hub-card" style="text-align:center;padding:24px 14px">
          <strong style="display:block;font-size:14px;margin-bottom:6px">還沒掃描今天的賭狗標的</strong>
          <div style="font-size:12px;color:var(--muted);margin-bottom:10px">
            系統會抓取三幣 5m / 15m / 1h 爆量與超買超賣數據，挑出最刺激的 50x / 75x / 100x 標的與插針埋伏點。
          </div>
          <button type="button" class="hub-btn-sm danger" style="padding:8px 16px;font-size:12.5px" data-dg-act="run" ${busyAttr}>立即幫我挑一隻</button>
        </div>
      `}

      <div class="hub-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
          <span class="hub-section-title">🤖 賭狗軍師 AI 點評（共用方案 B Key）</span>
          <button type="button" class="hub-btn-sm ${hasKey ? 'active' : ''}" data-dg-act="ai" ${busyAttr}>${dg.aiLoading ? '算牌中…' : hasKey ? 'AI 幫挑一把' : '前往設 Key'}</button>
        </div>
        ${dg.aiError ? `<div style="font-size:11px;color:var(--danger)">${escapeHtml(dg.aiError)}</div>` : ''}
        ${dg.aiComment
          ? `<div style="font-size:11.5px;line-height:1.6;background:var(--surface-2);border-radius:9px;padding:9px">${formatAiTextHtml(dg.aiComment)}</div>`
          : `<div style="font-size:11px;color:var(--muted)">${hasKey ? '點擊右上「AI 幫挑一把」，由 Gemini 直接幫你拍板要賭哪隻與建議倍數。' : '在「分析」頁填入 Gemini API Key 後可啟用 AI 軍師點評；目前可直接按上方「複製摘要」詢問。'}</div>`}
      </div>
    `;

    el.querySelector('[data-dg-act="toggle-dry"]')?.addEventListener('click', () => {
      const wantDry = !settings.ex.dryRun;
      if (!wantDry && !window.confirm('確定切換成「實盤執行」？賭狗單 50x/75x/100x 波動極大，將真實扣除交易所楓幣！')) return;
      if (state.ex.running) stopExBot();
      settings.ex.dryRun = wantDry;
      saveSettings();
      renderExchangeViews();
    });
    el.querySelector('[data-dg-act="toggle-nosl"]')?.addEventListener('click', () => {
      settings.ex.degen.noSl = !settings.ex.degen.noSl;
      saveSettings();
      if (state.ex.degen.items.length) runDegenAnalysis();
      else renderExchangeDegen();
    });
    el.querySelector('[data-dg-act="run"]')?.addEventListener('click', () => runDegenAnalysis());
    el.querySelector('[data-dg-act="copy"]')?.addEventListener('click', () => {
      const txt = buildDegenSummaryText();
      if (txt && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(txt).then(() => setStatus('已複製賭狗分析摘要'));
      }
    });
    el.querySelector('[data-dg-act="ai"]')?.addEventListener('click', () => {
      if (!(settings.ex.geminiApiKey || '').trim()) {
        state.ex.analysis.showKeyConfig = true;
        showPage('ex_analysis');
        renderExchangeAnalysis();
        return;
      }
      runDegenAiPick();
    });

    el.querySelectorAll('[data-dg-pcts] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.degen.budgetMode = 'pct';
        settings.ex.degen.budgetPct = Number(b.dataset.dpct);
        saveSettings();
        if (state.ex.degen.items.length) runDegenAnalysis();
        else renderExchangeDegen();
      });
    });
    el.querySelectorAll('[data-dg-sl-chips] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.degen.slRoi = Number(b.dataset.dsl);
        saveSettings();
        if (state.ex.degen.items.length) runDegenAnalysis();
        else renderExchangeDegen();
      });
    });
    el.querySelectorAll('[data-dg-lev] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.degen.levPref = b.dataset.val === 'auto' ? 'auto' : Number(b.dataset.val);
        saveSettings();
        if (state.ex.degen.items.length) runDegenAnalysis();
        else renderExchangeDegen();
      });
    });
    el.querySelectorAll('[data-dg-sel]').forEach(sel => {
      sel.addEventListener('change', () => {
        settings.ex.degen[sel.dataset.dgSel] = sel.value;
        saveSettings();
        renderExchangeDegen();
      });
    });
    el.querySelectorAll('[data-dg-num]').forEach(inp => {
      inp.addEventListener('change', () => {
        const key = inp.dataset.dgNum;
        let v = parseFloat(inp.value);
        if (!Number.isFinite(v) || v < 0) v = 0;
        if (key === 'budgetPct') v = Math.max(1, Math.min(100, v));
        if (key === 'budgetFixed') v = Math.max(10000, v);
        settings.ex.degen[key] = v;
        saveSettings();
        if (state.ex.degen.items.length) runDegenAnalysis();
        else renderExchangeDegen();
      });
    });

    el.querySelectorAll('[data-dg-mkt]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.ex.degen.items[Number(btn.dataset.dgMkt)];
        if (item) executeDegenMarketOrder(item);
      });
    });
    el.querySelectorAll('[data-dg-wick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.ex.degen.items[Number(btn.dataset.dgWick)];
        if (!item) return;
        const ws = { ...item.wickSetup, margin: calcDegenBudget() };
        fillPlannedOrderToGame(ws);
      });
    });
  }

  function renderExchangeHistory() {
    const el = dom.views.ex_history;
    if (!el) return;
    const cfg = settings.ex;
    const srcTab = cfg.historySource || 'helper';
    const modeFilter = cfg.historyModeFilter || 'all';
    const tagFilter = cfg.historyTagFilter || 'all';

    let viewList = [];
    let breakdownHtml = '';
    if (srcTab === 'game') {
      viewList = (state.ex.gameHistory || []).slice();
    } else {
      const baseAll = state.ex.history || [];
      const modeFiltered = baseAll.filter(x => modeFilter === 'all' ? true : (modeFilter === 'real' ? !x.simulated : !!x.simulated));
      const regList = modeFiltered.filter(x => x.tag !== '賭狗');
      const degList = modeFiltered.filter(x => x.tag === '賭狗');
      const calcStat = arr => {
        const w = arr.filter(x => x.pnl > 0).length;
        const p = arr.reduce((s, x) => s + (Number(x.pnl) || 0), 0);
        return { n: arr.length, w, wr: arr.length ? Math.round((w / arr.length) * 100) : 0, p };
      };
      const rs = calcStat(regList);
      const ds = calcStat(degList);
      breakdownHtml = `
        <div class="hub-card" style="padding:8px 10px;display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11px">
          <div>
            <span style="color:var(--muted)">常規 / 分析單（${rs.n} 筆）</span><br>
            勝率 <strong>${rs.wr}%</strong>｜<strong class="${rs.p > 0 ? 'hub-pnl-pos' : rs.p < 0 ? 'hub-pnl-neg' : ''}">${rs.p >= 0 ? '+' : ''}${formatCompactPrice(rs.p)}</strong>
          </div>
          <div>
            <span style="color:var(--muted)">🎰 賭狗單（${ds.n} 筆）</span><br>
            勝率 <strong>${ds.wr}%</strong>｜<strong class="${ds.p > 0 ? 'hub-pnl-pos' : ds.p < 0 ? 'hub-pnl-neg' : ''}">${ds.p >= 0 ? '+' : ''}${formatCompactPrice(ds.p)}</strong>
          </div>
        </div>
      `;
      viewList = modeFiltered.filter(x => tagFilter === 'all' ? true : (tagFilter === 'degen' ? x.tag === '賭狗' : x.tag !== '賭狗'));
    }

    const wins = viewList.filter(x => x.pnl > 0).length;
    const totalPnl = viewList.reduce((s, x) => s + (Number(x.pnl) || 0), 0);
    const totalFees = viewList.reduce((s, x) => s + (Number(x.fee) || 0), 0);
    const winRate = viewList.length ? Math.round((wins / viewList.length) * 100) : 0;

    el.innerHTML = `
      <div class="hub-seg" style="margin-bottom:8px" data-ex-h-src>
        <button type="button" data-hsrc="helper" class="${srcTab === 'helper' ? 'active' : ''}">小幫手紀錄 (${state.ex.history.length})</button>
        <button type="button" data-hsrc="game" class="${srcTab === 'game' ? 'active' : ''}">遊戲實盤歷史 (${state.ex.gameHistory.length})</button>
      </div>

      ${srcTab === 'helper' ? `
        <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap" data-ex-h-filters>
          ${[['all', '全部'], ['real', '僅實盤'], ['sim', '僅模擬']].map(([v, l]) => `<button type="button" class="hub-chip${modeFilter === v ? ' active' : ''}" data-hmode="${v}">${l}</button>`).join('')}
          <span style="color:var(--border)">｜</span>
          ${[['all', '全部類型'], ['regular', '常規'], ['degen', '賭狗']].map(([v, l]) => `<button type="button" class="hub-chip${tagFilter === v ? ' active' : ''}" data-htag="${v}">${l}</button>`).join('')}
        </div>
      ` : ''}

      <div class="hub-kpi-grid">
        <div class="hub-kpi"><strong>${viewList.length}</strong><span>筆數／勝率 ${winRate}%</span></div>
        <div class="hub-kpi"><strong class="${totalPnl > 0 ? 'hub-pnl-pos' : totalPnl < 0 ? 'hub-pnl-neg' : ''}">${totalPnl >= 0 ? '+' : ''}${formatCompactPrice(totalPnl)}</strong><span>累計淨損益</span></div>
        <div class="hub-kpi"><strong>${formatCompactPrice(totalFees)}</strong><span>累計手續費</span></div>
      </div>

      ${breakdownHtml}

      <div class="hub-section-bar" style="margin-top:0;flex-wrap:wrap;gap:6px">
        <span class="hub-section-title">${srcTab === 'game' ? '遊戲實盤歷史明細' : '小幫手交易明細'}</span>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          <button type="button" class="hub-btn-sm active" data-ex-h="sync" ${state.ex.syncingOrders ? 'disabled' : ''}>${state.ex.syncingOrders ? '同步中…' : '同步遊戲歷史'}</button>
          <button type="button" class="hub-btn-sm" data-ex-h="copy-csv">複製CSV</button>
          <button type="button" class="hub-btn-sm" data-ex-h="dl-csv">下載CSV</button>
          <button type="button" class="hub-btn-sm" data-ex-h="probe">探測</button>
          ${srcTab === 'helper' ? `<button type="button" class="hub-btn-sm" data-ex-h="clear">清空</button>` : ''}
        </div>
      </div>
      <div data-ex-h-list></div>
    `;

    el.querySelectorAll('[data-ex-h-src] button').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.historySource = b.dataset.hsrc;
        saveSettings();
        renderExchangeHistory();
      });
    });
    el.querySelectorAll('[data-hmode]').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.historyModeFilter = b.dataset.hmode;
        saveSettings();
        renderExchangeHistory();
      });
    });
    el.querySelectorAll('[data-htag]').forEach(b => {
      b.addEventListener('click', () => {
        settings.ex.historyTagFilter = b.dataset.htag;
        saveSettings();
        renderExchangeHistory();
      });
    });
    el.querySelector('[data-ex-h="sync"]')?.addEventListener('click', async () => {
      await syncOrdersFromDrawer({ includeHistory: true });
      settings.ex.historySource = 'game';
      saveSettings();
      renderExchangeHistory();
    });
    el.querySelector('[data-ex-h="copy-csv"]')?.addEventListener('click', () => copyExCsv(srcTab));
    el.querySelector('[data-ex-h="dl-csv"]')?.addEventListener('click', () => downloadExCsv(srcTab));
    el.querySelector('[data-ex-h="probe"]')?.addEventListener('click', diagnoseExchangeDom);
    el.querySelector('[data-ex-h="clear"]')?.addEventListener('click', () => {
      if (!state.ex.history.length || !window.confirm('確定清空小幫手紀錄？（不會影響遊戲伺服器歷史）')) return;
      state.ex.history = [];
      saveExHistory();
      renderExchangeHistory();
      renderExchangeDash();
    });

    const box = el.querySelector('[data-ex-h-list]');
    if (!viewList.length) {
      box.innerHTML = `<div class="hub-empty"><strong>${srcTab === 'game' ? '尚未同步遊戲實盤歷史' : '尚無符合篩選的紀錄'}</strong>${srcTab === 'game' ? '點擊上方「同步遊戲歷史」，直接讀回遊戲內含真實手續費與資金費的結算明細。' : '啟動模擬演練或實盤交易後，每筆平倉損益會記錄於此。'}</div>`;
      return;
    }

    viewList.forEach(item => {
      const card = document.createElement('div');
      card.className = 'hub-card';
      if (srcTab === 'game') {
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
              <strong>${escapeHtml(item.symbol)}</strong>
              <span class="hub-tag ${item.side === 'long' ? 'exact' : 'none'}">${item.side === 'long' ? '多' : '空'} ${item.leverage}x</span>
              <span class="hub-tag">${escapeHtml(item.actionText || '平倉')}</span>
            </div>
            <strong class="${item.pnl >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg'}">${item.pnl >= 0 ? '+' : ''}${formatNumber(item.pnl)}</strong>
          </div>
          <div style="font-size:11.5px;color:var(--muted)">
            開 ${formatNumber(item.entryPrice)} → 平 ${formatNumber(item.exitPrice)}｜手續費 ${formatNumber(item.fee)}｜資金費 ${formatNumber(item.fundingFee)}<br>
            毛損益 ${item.grossPnl >= 0 ? '+' : ''}${formatNumber(item.grossPnl)}・${escapeHtml(item.closedAtText)}
          </div>
        `;
      } else {
        const timeStr = new Date(item.closedAt).toLocaleString('zh-TW', { hour12: false });
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
              <strong>${escapeHtml(item.symbol)}</strong>
              <span class="hub-tag ${item.side === 'long' ? 'exact' : 'none'}">${item.side === 'long' ? '做多' : '做空'} ${item.leverage}x</span>
              <span class="hub-tag">${item.simulated ? '模擬' : '實盤'}</span>
              ${item.tag ? `<span class="hub-tag ${item.tag === '賭狗' ? 'none' : 'near'}">${escapeHtml(item.tag)}</span>` : ''}
            </div>
            <strong class="${item.pnl >= 0 ? 'hub-pnl-pos' : 'hub-pnl-neg'}">${item.pnl >= 0 ? '+' : ''}${formatNumber(item.pnl)}</strong>
          </div>
          <div style="font-size:11.5px;color:var(--muted)">
            ${formatNumber(item.entryPrice)} → ${formatNumber(item.exitPrice)}（淨 ${item.roiPct >= 0 ? '+' : ''}${item.roiPct}%）｜本金 ${formatCompactPrice(item.margin)}${item.fee ? `｜估費 ~${formatCompactPrice(item.fee)}` : ''}<br>
            ${escapeHtml(item.reason)}・${escapeHtml(timeStr)}
          </div>
        `;
      }
      box.appendChild(card);
    });
  }

  function renderExchangeLive() {
    renderExchangeDash();
    renderExchangeHistory();
    renderNav();
    updateFooterUI();
  }

  function renderExchangeViews() {
    renderExchangeDash();
    renderExchangeAnalysis();
    renderExchangeDegen();
    renderExchangeHistory();
    renderNav();
    updateFooterUI();
  }

  function renderAll() {
    renderUpdateBanner();
    renderModuleBar();
    renderNav();
    renderScanView();
    renderEquipmentView();
    renderConsumablesView();
    renderResults();
    renderStall();
    renderExchangeDash();
    renderExchangeAnalysis();
    renderExchangeDegen();
    renderExchangeHistory();
    renderBossDash();
    renderBossLog();
    renderQuizLive();
    renderQuizBank();
    updateFooterUI();
  }

  /* ==========================================================================
   * 11. 啟動與 SPA 自動補掛（強化更新重整後第一時間必現身）
   * ========================================================================== */
  let bootDone = false;
  let remountTimer = null;

  function boot() {
    if (!document.body) return false;
    if (bootDone && document.getElementById(ROOT_ID)) {
      window.__szgMarketHubMounted = true;
      return true;
    }
    bootDone = true;

    try { loadExHistory(); } catch (_) { /* ignore */ }
    try { loadBossStorage(); } catch (_) { /* ignore */ }
    try { loadQuizStorage(); } catch (_) { /* ignore */ }

    try {
      buildUI();
      showPage(
        settings.activeModule === 'exchange' ? (settings.exPage || 'ex_dash')
        : settings.activeModule === 'boss' ? (settings.bossPage || 'boss_dash')
        : settings.activeModule === 'quiz' ? (settings.quizPage || 'quiz_live')
        : 'scan'
      );
      window.__szgMarketHubMounted = !!document.getElementById(ROOT_ID);
      if (window.__szgMarketHubMounted) {
        try { sessionStorage.removeItem('szg_hub_reload_once_v2'); } catch (_) { /* ignore */ }
        try {
          const curUrl = new URL(window.location.href);
          if (curUrl.searchParams.has('_szg_u')) {
            curUrl.searchParams.delete('_szg_u');
            window.history.replaceState(null, '', curUrl.pathname + curUrl.search + curUrl.hash);
          }
        } catch (_) { /* ignore */ }
      }
    } catch (err) {
      bootDone = false;
      try { console.error('[SZG Helper] buildUI 異常：', err); } catch (_) { /* ignore */ }
      return false;
    }

    if (settings.activeModule === 'boss') {
      setTimeout(() => refreshBossStatus(true), 800);
    }
    try { startQuizWatcher(); } catch (_) { /* ignore */ }
    if (settings.activeModule === 'quiz' && settings.quiz?.autoSyncOnEnter && getQuizRelayUrl()) {
      setTimeout(() => syncQuizCloudBank({ silent: true, minGapMs: 30000 }), 900);
    }
    try { startExQuoteTicker(); } catch (_) { /* ignore */ }
    try { restoreSession(); } catch (_) { /* ignore */ }

    // 更新啟動熔斷計數歸零：代表此版本已順利掛載 UI
    try {
      const m = bootReadMeta();
      let dirty = false;
      if (m.bootFailCount || m.scriptFailCount) {
        m.bootFailCount = 0;
        m.scriptFailCount = 0;
        m.failedVersion = '';
        dirty = true;
      }
      if (m.justUpdatedTo && bootCmpVer(VERSION, m.justUpdatedTo) >= 0) {
        addLog(`已完成更新並啟動 v${VERSION}（來源：${activeSourceLabel()}）。`);
        m.justUpdatedTo = '';
        m.justUpdatedAt = 0;
        dirty = true;
      }
      if (dirty) bootWriteMeta(m);
    } catch (_) { /* ignore */ }

    if (window.__szgHubRuntime?.fallbackReason) {
      addLog(`自動更新備援提示：${window.__szgHubRuntime.fallbackReason}`);
    }
    try { syncUpdaterConfigToMeta(); } catch (_) { /* ignore */ }
    if (settings.updater.autoCheck) {
      setTimeout(() => checkForUpdates({ silent: true }), 2200);
    }
    if (!window.__szgVisUpdateBound) {
      window.__szgVisUpdateBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          maybeBackgroundCheckUpdate('visibility');
        }
      });
    }
    if (!state.updater.checkTimer) {
      state.updater.checkTimer = setInterval(() => {
        if (settings.updater.autoCheck && !state.updater.checking && !state.updater.updating) {
          checkForUpdates({ silent: true });
        }
      }, 30 * 60 * 1000);
    }
    if (settings.activeModule === 'exchange' && !settings.minimized) {
      setTimeout(() => maybeAutoEnterExchange('boot', { waitForNavMs: 8000, ignoreCooldown: true }), 400);
    }
    if (!remountTimer) {
      remountTimer = setInterval(() => {
        if (!document.getElementById(ROOT_ID) && document.body) {
          try {
            buildUI();
            showPage(
              settings.activeModule === 'exchange' ? (settings.exPage || 'ex_dash')
              : settings.activeModule === 'boss' ? (settings.bossPage || 'boss_dash')
              : settings.activeModule === 'quiz' ? (settings.quizPage || 'quiz_live')
              : (PAGE_ORDER.includes(state.page) ? state.page : 'scan')
            );
            window.__szgMarketHubMounted = !!document.getElementById(ROOT_ID);
          } catch (_) { /* ignore */ }
        }
      }, 2000);
    }
    return true;
  }

  function ensureBootMounted() {
    if (boot()) return;
    const startWait = Date.now();
    const retry = () => {
      if (boot()) return;
      if (Date.now() - startWait < 20000) {
        setTimeout(retry, 150);
      }
    };
    setTimeout(retry, 80);
  }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', ensureBootMounted, { once: true });
    }
    window.addEventListener('load', ensureBootMounted, { once: true });
    window.addEventListener('pageshow', ensureBootMounted);
    ensureBootMounted();
  }

  // ---- 引導派發：判斷由基底檔直接啟動、從 localStorage 快取熱切換，或走 jsDelivr／GitHub Pages ----
  const __rt = window.__szgHubRuntime;
  if (__rt && __rt.delegated) {
    __rt.activeVersion = FILE_VERSION;
    __szgMainApp();
    return;
  }

  const rt = window.__szgHubRuntime = {
    baseVersion: FILE_VERSION,
    activeVersion: FILE_VERSION,
    activeSource: 'local',
    fallbackReason: '',
    delegated: false,
    baseScript: true
  };

  const meta = bootReadMeta();
  let cachedCode = '';
  try { cachedCode = localStorage.getItem(UPDATE_CACHE_KEY) || ''; } catch (_) { /* ignore */ }
  const cachedVer = cachedCode ? bootParseVer(cachedCode) : '';

  // 若使用者後來手動將較新/同版主檔放回 iPhone 檔案，自動清除舊快取避免倒退
  if (cachedVer && bootCmpVer(cachedVer, FILE_VERSION) <= 0) {
    try { localStorage.removeItem(UPDATE_CACHE_KEY); } catch (_) { /* ignore */ }
    if (meta.version && bootCmpVer(meta.version, FILE_VERSION) <= 0) {
      meta.mode = 'cache';
      meta.version = FILE_VERSION;
      meta.bootFailCount = 0;
      meta.scriptFailCount = 0;
      meta.failedVersion = '';
      bootWriteMeta(meta);
    }
    cachedCode = '';
  }

  // 路徑 1（現況預設）：localStorage 快取 ＋ new Function（零延遲、可離線、保留 document-start）
  if (meta.mode !== 'script' && cachedCode && cachedVer && bootCmpVer(cachedVer, FILE_VERSION) > 0 && cachedCode.includes('__szgMarketHubLoaded')) {
    const fuseTripped = (meta.bootFailCount || 0) >= 2 && meta.failedVersion === cachedVer;
    if (!fuseTripped) {
      meta.bootFailCount = (meta.bootFailCount || 0) + 1;
      meta.failedVersion = cachedVer;
      bootWriteMeta(meta);
      rt.delegated = true;
      rt.activeSource = 'cache';
      rt.activeVersion = cachedVer;
      try {
        const fn = new Function(cachedCode);
        fn();
        if (window.__szgMarketHubLoaded) {
          // UI 掛載看門狗：若快取版已宣告載入但在 body 出現後 4.5 秒仍未掛出小幫手，自動改用內建版強制掛載
          const wdStart = Date.now();
          (function watchMount() {
            if (document.getElementById('szg-hub-root') || window.__szgMarketHubMounted) return;
            if (!document.body && Date.now() - wdStart < 10000) {
              setTimeout(watchMount, 200);
              return;
            }
            if (Date.now() - wdStart < 4500) {
              setTimeout(watchMount, 250);
              return;
            }
            if (!document.getElementById('szg-hub-root') && !window.__szgMarketHubMounted) {
              let reloadGuard = '';
              try { reloadGuard = sessionStorage.getItem('szg_hub_reload_once_v2') || ''; } catch (_) { /* ignore */ }
              if (reloadGuard === cachedVer) {
                try { sessionStorage.removeItem('szg_hub_reload_once_v2'); } catch (_) { /* ignore */ }
                try { window.location.replace(window.location.href); return; } catch (_) { /* ignore */ }
              }
              rt.delegated = false;
              rt.activeSource = 'local';
              rt.activeVersion = FILE_VERSION;
              rt.fallbackReason = `快取 v${cachedVer} 逾時未掛載介面，已自動切換內建 v${FILE_VERSION}`;
              __szgMainApp(true);
            }
          })();
          return;
        }
        throw new Error('快取腳本未完成初始化');
      } catch (err) {
        rt.delegated = false;
        rt.activeSource = 'local';
        rt.activeVersion = FILE_VERSION;
        const msg = String(err && err.message || err || '');
        const isCsp = (err && err.name === 'EvalError') || /Content Security Policy|unsafe-eval|prohibited|CSP/i.test(msg);
        if (isCsp) {
          meta.mode = 'script';
          meta.version = cachedVer;
          meta.lastError = '偵測到 CSP 限制 new Function，已改走第二路徑';
          bootWriteMeta(meta);
          rt.fallbackReason = meta.lastError;
          startDelegatedScriptFallback(rt, meta, __szgMainApp);
          return;
        }
        rt.fallbackReason = `快取啟動失敗：${msg}`;
        meta.lastError = rt.fallbackReason;
        bootWriteMeta(meta);
        if (bootSafeBuildFallbackUrls(meta).length) {
          meta.version = cachedVer;
          startDelegatedScriptFallback(rt, meta, __szgMainApp);
          return;
        }
      }
    } else {
      rt.fallbackReason = `快取 v${cachedVer} 啟動失敗多次，已自動退回內建 v${FILE_VERSION}`;
    }
  }

  // 路徑 2（備援）：CSP 阻擋或明確設為 script 模式時，改以 <script src> 載入 jsDelivr ／ GitHub Pages
  if (meta.mode === 'script' && meta.version && bootCmpVer(meta.version, FILE_VERSION) > 0) {
    startDelegatedScriptFallback(rt, meta, __szgMainApp);
    return;
  }

  // 預設啟動基底檔本身
  __szgMainApp();
})();
