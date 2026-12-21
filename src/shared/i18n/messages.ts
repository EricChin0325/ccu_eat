import { useLocale } from './language';
import type { ResolvedLocale } from './types';

export interface AppMessages {
  app: {
    srTitle: string;
    mapLoading: string;
    mapRegionAria: string;
    listRegionAria: string;
    collapseDrawerAria: string;
    expandDrawerAria: string;
    clearSelection: string;
    mockNotice: string;
    mockBadge: string;
  };
  search: {
    regionAria: string;
    placeholder: string;
    inputAria: string;
    clearSearchAria: string;
    filterBtn: string;
    prefsBtn: string;
    prefsBtnAria: string;
    viewList: string;
    viewSplit: string;
    viewMap: string;
    quickCuisine: string;
    quickBudget: string;
    quickOpenNow: string;
    quickFreeRefill: string;
    quickOtherFeatures: string;
    budgetUnder: (amount: number) => string;
    budgetAny: string;
    budgetNoLimit: string;
    budgetLabel: string;
    budgetStrictToggle: string;
    budgetStrictHint: string;
    budgetReset: string;
    popoverClose: string;
    clearAll: string;
    selectedCount: (n: number) => string;
    cuisineSubcategoryHint: string;
  };
  filterModal: {
    title: string;
    closeAria: string;
    sortSection: string;
    sortDefault: string;
    sortPersonal: string;
    sortPriceAsc: string;
    sortDistanceAsc: string;
    sortTimeAsc: string;
    sortByOriginNote: (origin: string, mode: string) => string;
    openNowLabel: string;
    favoritesOnlyLabel: string;
    cuisineSection: string;
    budgetSection: string;
    freeRefillSection: string;
    otherFeaturesSection: string;
    resetBtn: string;
    applyBtn: (count: number) => string;
  };
  whatToEat: {
    regionAria: string;
    title: string;
    subtitle: string;
    drawBtn: string;
    shuffleBtn: string;
    prefsBtn: string;
    secondaryFallbackBadge: string;
    emptyAllClosedTitle: string;
    emptyAllClosedDesc: string;
    emptyHardFilterTitle: string;
    emptyHardFilterDesc: string;
    emptyUnreachableTitle: string;
    emptyUnreachableDesc: string;
    emptyDatasetTitle: string;
    emptyDatasetDesc: string;
    updatingTravel: string;
    reasons: {
      open_now: string;
      closing_soon: string;
      hours_unverified_fallback: string;
      favorite: string;
      cuisine_match: string;
      feature_match: string;
      budget_match: string;
      travel_fast: string;
      travel_rough_reference: string;
    };
  };
  preferences: {
    dialogTitle: string;
    closeAria: string;
    tabSettings: string;
    tabFavorites: (count: number) => string;
    travelModeTitle: string;
    travelModeNone: string;
    scooterParkingTitle: string;
    scooterParkingHint: string;
    scooterParkingUnset: string;
    cuisinesTitle: string;
    cuisinesHint: string;
    featuresTitle: string;
    featuresHint: string;
    budgetTitle: string;
    budgetHint: string;
    maxTravelTitle: string;
    maxTravelAny: string;
    maxTravelWithin: (mins: number) => string;
    themeTitle: string;
    themeSystem: string;
    themeLight: string;
    themeDark: string;
    languageTitle: string;
    languageHint: string;
    languageSystem: string;
    privacyTitle: string;
    privacyDesc: string;
    clearAllBtn: string;
    clearConfirmPrompt: string;
    cancelBtn: string;
    confirmClearBtn: string;
    resetDefaultsBtn: string;
    saveBtn: string;
    favoritesEmptyTitle: string;
    favoritesEmptyDesc: string;
    filterFavoritesBtn: string;
    clearFavoritesBtn: string;
    locateOnMap: string;
    detailsLink: string;
    removeFavoriteAria: (name: string) => string;
  };
  radar: {
    dialogAria: string;
    closeAria: string;
    title: string;
    subtitle: string;
    openNowOnly: string;
    cuisineLabel: string;
    featuresLabel: string;
    inheritedLabel: string;
    clearConditions: string;
    matchingCount: (count: number) => string;
    noMatchesHint: string;
    drawBtn: string;
    scanningStatus: (count: number) => string;
    fallbackCaption: string;
    searchTagPrefix: (q: string) => string;
    favoritesOnlyTag: string;
    budgetTag: (amount: number, strict: boolean) => string;
    editFiltersBtn: string;
    redrawBtn: string;
    restartRoundBtn: string;
  };
  map: {
    regionAria: string;
    zoneBtnAria: (label: string) => string;
    zoneMenuTitle: string;
    travelBtnAria: (modeLabel: string) => string;
    travelMenuTitle: string;
    scooterParkingSection: string;
    scooterParkingAuto: string;
    ebikeRuleNote: string;
    originBtnAria: (originLabel: string) => string;
    originMenuTitle: string;
    useGps: string;
    locatingGps: string;
    pickOnMap: string;
    campusLandmarksTitle: string;
    pickingBanner: string;
    cancelPicking: string;
    gpsBannerPickBtn: string;
    dismissBannerAria: string;
    outOfAreaTitle: string;
    outOfAreaSwitchGate: string;
    outOfAreaKeep: string;
    fallbackTitle: string;
    fallbackDesc: string;
    fallbackRetry: string;
    fallbackSwitchList: string;
    pinChooserTitle: (count: number) => string;
    pinChooserCloseAria: string;
    attributionAria: string;
  };
  sheet: {
    regionAria: string;
    tapExpandAria: string;
    tapToggleAria: string;
    tapCollapseAria: string;
    exploreSummary: (count: number) => string;
    filteredSummary: (count: number) => string;
    streetCombinedSummary: (mapCount: number, streetCount: number) => string;
    listHeaderAll: (count: number) => string;
    listHeaderFiltered: (shown: number, total: number) => string;
    listHeaderStreetCombined: (mapCount: number, streetCount: number) => string;
    swipeBackMap: string;
  };
  list: {
    originPrefix: (originLabel: string) => string;
    updatingRoute: string;
    routeFallbackNotice: string;
    retryRouteBtn: string;
    detailShort: string;
    favoriteAddAria: (name: string) => string;
    favoriteRemoveAria: (name: string) => string;
    lateNightBadge: string;
    emptyTitle: string;
    emptyClearAll: string;
    emptyRelaxQuery: string;
    emptyRelaxOpenNow: string;
    emptyRelaxBudget: string;
    emptyRelaxFavorites: string;
    emptyRelaxFilters: string;
    streetHeading: (count: number) => string;
    streetDesc: string;
    streetOpenMap: string;
  };
  quickPreview: {
    ariaLabel: (name: string) => string;
    closeAria: string;
    fromOrigin: (origin: string) => string;
    updating: string;
    detailBtn: string;
  };
  detail: {
    notFoundTitle: string;
    notFoundDesc: string;
    backToMap: string;
    backToList: string;
    favoriteSaved: string;
    favoriteAdd: string;
    priceSectionTitle: string;
    priceUnknownTitle: string;
    priceUnknownDesc: string;
    priceVerifiedBadge: string;
    locationSectionTitle: string;
    addressPending: string;
    travelUpdating: string;
    travelPending: string;
    retryRoadGraph: string;
    includeOriginToggle: (origin: string) => string;
    googleMapsNav: string;
    openInGoogleMaps: string;
    mapsReviewNote: string;
    hoursSectionTitle: string;
    hoursPending: string;
    hoursConflictBadge: string;
    todayBadge: string;
    closedDay: string;
    menuSectionTitle: string;
    menuEmpty: string;
    menuPhotoHeading: string;
    menuPhotoTapHint: string;
    menuPhotoCloseAria: string;
    menuPhotoZoomIn: string;
    menuPhotoZoomOut: string;
    menuPhotoReset: string;
    menuPhotoError: string;
    menuPhotoOldNotice: string;
    contactSectionTitle: string;
    phoneLabel: string;
    orderingLabel: string;
    officialLabel: string;
    contactEmpty: string;
    traitsSectionTitle: string;
    cuisineRowLabel: string;
    featuresRowLabel: string;
    occasionsRowLabel: string;
    flavorsRowLabel: string;
    provenanceTitle: string;
    lastVerifiedLabel: (date: string) => string;
    stalenessWarning: string;
    conflictNotesTitle: string;
    originalSignboardLabel: string;
  };
  routing: {
    modes: {
      walking: string;
      ebike: string;
      scooter: string;
    };
    shortModes: {
      walking: string;
      ebike: string;
      scooter: string;
    };
    approxMinutes: (mins: number) => string;
    roughApproxMinutes: (mins: number) => string;
    lessThanOneMin: string;
    straightRef: (dist: string) => string;
    roughBadge: string;
    straightBadge: string;
    prohibitedBadge: string;
    unreachableBadge: string;
    pushingBadge: string;
    transferBadge: string;
    campusWalkOnly: string;
    noLegalRoute: string;
    cannotCalculate: string;
    gpsNotGrantedDefaultGate: string;
    gpsDenied: string;
    gpsTimeout: string;
    gpsUnavailable: string;
    gpsUnsupported: string;
    gpsLowAccuracy: (meters: number) => string;
    legWalk: string;
    legEbikeRide: string;
    legEbikePush: string;
    legScooterRide: string;
    legParkingBuffer: string;
    legAccess: string;
  };
}

export const MESSAGES: Readonly<Record<ResolvedLocale, AppMessages>> = {
  'zh-TW': {
    app: {
      srTitle: '中正吃什麼？｜CCU Eats 中正大學周邊美食探索',
      mapLoading: '地圖載入中…',
      mapRegionAria: '校園美食地圖區域',
      listRegionAria: '餐廳清單區域',
      collapseDrawerAria: '收合左側餐廳清單面板',
      expandDrawerAria: '展開左側餐廳清單面板',
      clearSelection: '取消選取',
      mockNotice: '皆為模擬測試點位',
      mockBadge: '測試資料',
    },
    search: {
      regionAria: '餐廳搜尋與快速篩選',
      placeholder: '搜尋店名、料理或特色',
      inputAria: '搜尋中正大學周邊餐廳',
      clearSearchAria: '清除搜尋字詞',
      filterBtn: '篩選',
      prefsBtn: '偏好',
      prefsBtnAria: '個人偏好與收藏',
      viewList: '展開全清單',
      viewSplit: '雙欄檢視',
      viewMap: '純地圖',
      quickCuisine: '食物種類',
      quickBudget: '預算',
      quickOpenNow: '營業中',
      quickFreeRefill: '免費續',
      quickOtherFeatures: '其他特色',
      budgetUnder: (amount) => `$${amount} 以下`,
      budgetAny: '不限預算',
      budgetNoLimit: '不限',
      budgetLabel: '單人預算上限',
      budgetStrictToggle: '僅顯示已確認價格',
      budgetStrictHint: '關閉時保留價格待更新的店家',
      budgetReset: '重設不限',
      popoverClose: '完成',
      clearAll: '清除條件',
      selectedCount: (n) => `已選 ${n} 項`,
      cuisineSubcategoryHint: '可進一步指定細分類',
    },
    filterModal: {
      title: '篩選與排序',
      closeAria: '關閉篩選面板',
      sortSection: '排序方式',
      sortDefault: '預設排序',
      sortPersonal: '個人偏好',
      sortPriceAsc: '價格由低到高',
      sortDistanceAsc: '距離最近',
      sortTimeAsc: '時間最短',
      sortByOriginNote: (origin, mode) => `依目前出發點「${origin}」與${mode}計算`,
      openNowLabel: '目前營業中',
      favoritesOnlyLabel: '只看收藏',
      cuisineSection: '食物種類',
      budgetSection: '單人預算上限',
      freeRefillSection: '免費續加',
      otherFeaturesSection: '其他店家特色',
      resetBtn: '重設全部',
      applyBtn: (count) => `套用（${count} 間）`,
    },
    whatToEat: {
      regionAria: '不知道吃什麼推薦',
      title: '不知道吃什麼？',
      subtitle: '依目前條件挑 3 家',
      drawBtn: '抽一間',
      shuffleBtn: '換一批',
      prefsBtn: '偏好',
      secondaryFallbackBadge: '時段待核對',
      emptyAllClosedTitle: '目前條件下多數店家已打烊',
      emptyAllClosedDesc: '建議調整營業中或篩選條件，或直接瀏覽完整餐廳清單。',
      emptyHardFilterTitle: '沒有符合目前條件的推薦餐廳',
      emptyHardFilterDesc: '可放寬搜尋關鍵字、預算或種類篩選後再試一次。',
      emptyUnreachableTitle: '目前出發點無法計算有效路線',
      emptyUnreachableDesc: '請切換出發位置或交通方式後再試。',
      emptyDatasetTitle: '目前尚無可推薦餐廳',
      emptyDatasetDesc: '請稍後再試。',
      updatingTravel: '更新交通中…',
      reasons: {
        open_now: '目前營業中',
        closing_soon: '即將打烊',
        hours_unverified_fallback: '時段待確認（次級候補）',
        favorite: '你的收藏',
        cuisine_match: '符合偏好料理',
        feature_match: '符合偏好特色',
        budget_match: '符合預算偏好',
        travel_fast: '交通省時',
        travel_rough_reference: '距離參考',
      },
    },
    preferences: {
      dialogTitle: '個人偏好與收藏',
      closeAria: '關閉個人偏好與收藏',
      tabSettings: '個人偏好',
      tabFavorites: (count) => `我的收藏（${count}）`,
      travelModeTitle: '預設交通方式',
      travelModeNone: '不指定',
      scooterParkingTitle: '常停放的校外機車停車場',
      scooterParkingHint: '有指定時，校內出發騎機車將以此場計算',
      scooterParkingUnset: '未指定',
      cuisinesTitle: '偏好的食物種類',
      cuisinesHint: '用於推薦加權，不會隱藏其他餐廳',
      featuresTitle: '偏好的店家特色',
      featuresHint: '僅為推薦加權，不隱藏未知店家',
      budgetTitle: '偏好預算（柔性參考）',
      budgetHint: '不隱藏價格待更新店家',
      maxTravelTitle: '偏好交通時間（柔性參考）',
      maxTravelAny: '不限',
      maxTravelWithin: (mins) => `${mins} 分內`,
      themeTitle: '外觀主題',
      themeSystem: '跟隨系統',
      themeLight: '淺色',
      themeDark: '深色',
      languageTitle: '顯示語言 / Language',
      languageHint: '預設跟隨系統語言',
      languageSystem: '跟隨系統',
      privacyTitle: '隱私與本機儲存說明',
      privacyDesc:
        '偏好設定與收藏僅保存在此瀏覽器本機，不上傳伺服器；本版本不蒐集瀏覽或搜尋紀錄，亦絕不儲存 GPS 座標、地圖選點座標或移動軌跡。',
      clearAllBtn: '清除全部本機資料',
      clearConfirmPrompt: '確定清除全部偏好與收藏？',
      cancelBtn: '取消',
      confirmClearBtn: '確定清除',
      resetDefaultsBtn: '恢復預設',
      saveBtn: '儲存偏好',
      favoritesEmptyTitle: '尚未收藏任何餐廳',
      favoritesEmptyDesc: '點擊餐廳卡片或詳情頁上的愛心圖示，就能快速建立自己的中正美食清單。',
      filterFavoritesBtn: '僅顯示收藏',
      clearFavoritesBtn: '清空收藏',
      locateOnMap: '在地圖查看',
      detailsLink: '詳情',
      removeFavoriteAria: (name) => `取消收藏 ${name}`,
    },
    radar: {
      dialogAria: '餐廳雷達',
      closeAria: '關閉抽選',
      title: '今天吃什麼？',
      subtitle: '從符合條件的店家中隨機等機率挑一間',
      openNowOnly: '只抽營業中',
      cuisineLabel: '料理種類',
      featuresLabel: '店家特色',
      inheritedLabel: '已套用首頁條件（僅影響這次抽選）',
      clearConditions: '清除條件',
      matchingCount: (count) => `共 ${count} 間符合`,
      noMatchesHint: '目前沒有符合條件的餐廳，請清除部分條件再試。',
      drawBtn: '幫我抽一間',
      scanningStatus: (count) => `掃描 ${count} 間餐廳...`,
      fallbackCaption: '位置示意，抽選完成後將顯示餐廳快速預覽',
      searchTagPrefix: (q) => `搜尋「${q}」`,
      favoritesOnlyTag: '只看收藏',
      budgetTag: (amount, strict) => `${strict ? '嚴格預算 ' : '預算 '}$${amount}`,
      editFiltersBtn: '修改抽選條件',
      redrawBtn: '再抽一間',
      restartRoundBtn: '重新開始',
    },
    map: {
      regionAria: '國立中正大學周邊餐廳地圖',
      zoneBtnAria: (label) => `目前視角：${label}，點擊切換中正周邊生活圈`,
      zoneMenuTitle: '切換生活圈視角',
      travelBtnAria: (modeLabel) => `交通方式：${modeLabel}，點擊切換交通方式`,
      travelMenuTitle: '選擇交通方式',
      scooterParkingSection: '機車停放位置',
      scooterParkingAuto: '未指定（依鄰近外圍場參考）',
      ebikeRuleNote: '校內人行紅磚道依校規採牽行速度計算',
      originBtnAria: (originLabel) => `定位與出發點設定（目前：${originLabel}）`,
      originMenuTitle: '設定出發位置',
      useGps: '使用目前 GPS 位置',
      locatingGps: '正在取得定位…',
      pickOnMap: '在地圖上點選出發位置',
      campusLandmarksTitle: '校園常用地點',
      pickingBanner: '請點擊地圖任一位置設為出發點',
      cancelPicking: '取消',
      gpsBannerPickBtn: '選地點',
      dismissBannerAria: '關閉定位訊息',
      outOfAreaTitle: '目前位置超出中正路網服務範圍',
      outOfAreaSwitchGate: '切換至校門口',
      outOfAreaKeep: '維持目前位置',
      fallbackTitle: '地圖暫時無法顯示',
      fallbackDesc: '您仍可直接透過清單搜尋、篩選並查看完整餐廳與菜單資訊。',
      fallbackRetry: '重新載入地圖',
      fallbackSwitchList: '切換至完整清單',
      pinChooserTitle: (count) => `此位置共有 ${count} 間餐廳`,
      pinChooserCloseAria: '關閉多餐廳選擇器',
      attributionAria: '地圖圖資來源與版權署名',
    },
    sheet: {
      regionAria: '餐廳清單底部面板',
      tapExpandAria: '向上拖曳或點擊展開餐廳清單',
      tapToggleAria: '拖曳或點擊切換全螢幕清單或地圖模式',
      tapCollapseAria: '向下拖曳或點擊返回整合模式',
      exploreSummary: (count) => `探索中正周邊 ${count} 間餐廳`,
      filteredSummary: (count) => `找到 ${count} 間符合條件的餐廳`,
      streetCombinedSummary: (mapCount, streetCount) =>
        `地圖 ${mapCount} 間 · 另有 ${streetCount} 間僅外部地圖`,
      listHeaderAll: (count) => `中正周邊清單（${count}）`,
      listHeaderFiltered: (shown, total) => `篩選結果（${shown} / ${total}）`,
      listHeaderStreetCombined: (mapCount, streetCount) =>
        `地圖 ${mapCount} 間 · 僅外部地圖 ${streetCount} 間`,
      swipeBackMap: '下滑回地圖',
    },
    list: {
      originPrefix: (originLabel) => `出發：${originLabel}`,
      updatingRoute: '路網計算中…',
      routeFallbackNotice: '路網暫時無法載入，顯示粗略估算',
      retryRouteBtn: '重試路網',
      detailShort: '詳情',
      favoriteAddAria: (name) => `收藏 ${name}`,
      favoriteRemoveAria: (name) => `取消收藏 ${name}`,
      lateNightBadge: '宵夜',
      emptyTitle: '找不到符合條件的餐廳',
      emptyClearAll: '清除全部篩選',
      emptyRelaxQuery: '清除搜尋字詞',
      emptyRelaxOpenNow: '包含目前休息中店家',
      emptyRelaxBudget: '放寬預算上限',
      emptyRelaxFavorites: '檢視全部餐廳（取消只看收藏）',
      emptyRelaxFilters: '放寬部分篩選條件',
      streetHeading: (count) => `僅外部地圖商家（${count}）`,
      streetDesc: '以下店家尚未完成站內點位建檔，可直接開啟 Google Maps 查看。',
      streetOpenMap: '開啟地圖',
    },
    quickPreview: {
      ariaLabel: (name) => `快速預覽 ${name}`,
      closeAria: '關閉快速預覽',
      fromOrigin: (origin) => `自 ${origin}`,
      updating: '更新中',
      detailBtn: '查看詳情',
    },
    detail: {
      notFoundTitle: '找不到這間餐廳',
      notFoundDesc: '該餐廳可能尚未建檔或網址有誤，請返回首頁繼續探索中正周邊美食。',
      backToMap: '返回地圖',
      backToList: '返回列表',
      favoriteSaved: '已收藏',
      favoriteAdd: '收藏',
      priceSectionTitle: '單人參考價位',
      priceUnknownTitle: '價位待更新',
      priceUnknownDesc: '尚無已確認之店內實價紀錄，可參考下方菜單照片或現場為準。',
      priceVerifiedBadge: '店內菜單參考',
      locationSectionTitle: '位置與交通',
      addressPending: '地址待確認',
      travelUpdating: '交通資訊計算中…',
      travelPending: '交通估算準備中…',
      retryRoadGraph: '重試路網計算',
      includeOriginToggle: (origin) => `導航帶入目前出發點（${origin}）`,
      googleMapsNav: 'Google Maps 導航',
      openInGoogleMaps: '在 Google Maps 查看',
      mapsReviewNote: '此處座標為生活圈參考位置，實際出入口請依現場招牌為準。',
      hoursSectionTitle: '營業時間',
      hoursPending: '營業時間待確認',
      hoursConflictBadge: '時段待核對',
      todayBadge: '今日',
      closedDay: '公休',
      menuSectionTitle: '菜單與餐點參考',
      menuEmpty: '目前尚無完整電子菜單，請參考現場菜單或店家公告。',
      menuPhotoHeading: '門市菜單照片',
      menuPhotoTapHint: '點擊照片可放大檢視',
      menuPhotoCloseAria: '關閉圖片檢視',
      menuPhotoZoomIn: '放大檢視圖片',
      menuPhotoZoomOut: '縮小檢視圖片',
      menuPhotoReset: '還原大小',
      menuPhotoError: '菜單照片載入失敗',
      menuPhotoOldNotice: '菜單照片拍攝時間較早，現場品項與價格可能已調整',
      contactSectionTitle: '聯絡與訂餐資訊',
      phoneLabel: '電話',
      orderingLabel: '線上點餐',
      officialLabel: '官方頁面',
      contactEmpty: '尚無公開電話或線上訂餐連結。',
      traitsSectionTitle: '料理分類與店家特色',
      cuisineRowLabel: '料理分類',
      featuresRowLabel: '店家特色',
      occasionsRowLabel: '適合時段／情境',
      flavorsRowLabel: '口味取向',
      provenanceTitle: '資料來源與更新紀錄',
      lastVerifiedLabel: (date) => `最後核對：${date}`,
      stalenessWarning: '部分資料核對時間已超過 90 天，實際營業與價格請以現場為準。',
      conflictNotesTitle: '待核對備註',
      originalSignboardLabel: '中文店名',
    },
    routing: {
      modes: {
        walking: '步行',
        ebike: '電動自行車',
        scooter: '機車',
      },
      shortModes: {
        walking: '步行',
        ebike: '電輔車',
        scooter: '機車',
      },
      approxMinutes: (mins) => `約 ${mins} 分`,
      roughApproxMinutes: (mins) => `粗估約 ${mins} 分`,
      lessThanOneMin: '約 1 分內',
      straightRef: (dist) => `直線參考 ${dist}`,
      roughBadge: '粗略估算',
      straightBadge: '直線參考',
      prohibitedBadge: '禁行',
      unreachableBadge: '無法規劃',
      pushingBadge: '含牽行路段',
      transferBadge: '含停車轉乘',
      campusWalkOnly: '校內路段依校規以步行計算',
      noLegalRoute: '目前運具無合法直達路線',
      cannotCalculate: '目前無法計算路線',
      gpsNotGrantedDefaultGate: '未開啟定位，目前以校門口計算',
      gpsDenied: '已拒絕定位權限，保留目前出發點',
      gpsTimeout: '定位逾時，保留目前出發點',
      gpsUnavailable: '無法取得定位，請改選校園地點',
      gpsUnsupported: '此瀏覽器不支援 GPS 定位',
      gpsLowAccuracy: (meters) => `定位精度約 ±${meters}m，結果僅供參考`,
      legWalk: '步行',
      legEbikeRide: '電動自行車騎乘',
      legEbikePush: '校內牽行',
      legScooterRide: '機車騎乘',
      legParkingBuffer: '取／停車緩衝',
      legAccess: '路口接駁',
    },
  },
  en: {
    app: {
      srTitle: 'CCU Eats — Campus Food Guide | National Chung Cheng University',
      mapLoading: 'Loading map…',
      mapRegionAria: 'Campus food map',
      listRegionAria: 'Restaurant list',
      collapseDrawerAria: 'Collapse restaurant list sidebar',
      expandDrawerAria: 'Expand restaurant list sidebar',
      clearSelection: 'Clear selection',
      mockNotice: 'Mock test points only',
      mockBadge: 'Test Data',
    },
    search: {
      regionAria: 'Restaurant search and quick filters',
      placeholder: 'Search places, dishes, or tags (e.g. beef noodle, halal)',
      inputAria: 'Search restaurants around CCU',
      clearSearchAria: 'Clear search',
      filterBtn: 'Filters',
      prefsBtn: 'Prefs',
      prefsBtnAria: 'Preferences & Saved Places',
      viewList: 'Full List',
      viewSplit: 'Split View',
      viewMap: 'Map Only',
      quickCuisine: 'Cuisine',
      quickBudget: 'Budget',
      quickOpenNow: 'Open Now',
      quickFreeRefill: 'Free Refills',
      quickOtherFeatures: 'More',
      budgetUnder: (amount) => `≤ NT$${amount}`,
      budgetAny: 'Any Budget',
      budgetNoLimit: 'No limit',
      budgetLabel: 'Max Meal Budget (per person)',
      budgetStrictToggle: 'Confirmed prices only',
      budgetStrictHint: 'When off, stores with TBD prices stay visible',
      budgetReset: 'Reset',
      popoverClose: 'Done',
      clearAll: 'Clear all',
      selectedCount: (n) => `${n} selected`,
      cuisineSubcategoryHint: 'Narrow down by dish type',
    },
    filterModal: {
      title: 'Filters & Sort',
      closeAria: 'Close filters',
      sortSection: 'Sort By',
      sortDefault: 'Default',
      sortPersonal: 'For You',
      sortPriceAsc: 'Price: Low to High',
      sortDistanceAsc: 'Nearest',
      sortTimeAsc: 'Fastest',
      sortByOriginNote: (origin, mode) => `Based on ${mode} from ${origin}`,
      openNowLabel: 'Open Now',
      favoritesOnlyLabel: 'Saved Only',
      cuisineSection: 'Cuisine Type',
      budgetSection: 'Budget per Person (NTD)',
      freeRefillSection: 'Free Refills & Drinks',
      otherFeaturesSection: 'Dietary & Store Traits',
      resetBtn: 'Reset All',
      applyBtn: (count) => `Show ${count} places`,
    },
    whatToEat: {
      regionAria: 'What to eat recommendations',
      title: 'Not sure what to eat?',
      subtitle: 'Pick 3 matching spots',
      drawBtn: 'Spin One',
      shuffleBtn: 'Shuffle',
      prefsBtn: 'Prefs',
      secondaryFallbackBadge: 'Hours TBD',
      emptyAllClosedTitle: 'Most matching spots are closed right now',
      emptyAllClosedDesc: 'Try adjusting your filters or browse the full list below.',
      emptyHardFilterTitle: 'No matching recommendations',
      emptyHardFilterDesc: 'Try relaxing your search keyword, budget, or cuisine filters.',
      emptyUnreachableTitle: 'Could not estimate routes from this origin',
      emptyUnreachableDesc: 'Try choosing a campus landmark or another travel mode.',
      emptyDatasetTitle: 'No recommendations available',
      emptyDatasetDesc: 'Please try again later.',
      updatingTravel: 'Updating routes…',
      reasons: {
        open_now: 'Open now',
        closing_soon: 'Closing soon',
        hours_unverified_fallback: 'Hours unverified (backup pick)',
        favorite: 'Saved favorite',
        cuisine_match: 'Matches your cuisine pref',
        feature_match: 'Matches your trait pref',
        budget_match: 'Within your budget',
        travel_fast: 'Quick trip',
        travel_rough_reference: 'Distance estimate',
      },
    },
    preferences: {
      dialogTitle: 'Preferences & Saved',
      closeAria: 'Close preferences and saved places',
      tabSettings: 'Preferences',
      tabFavorites: (count) => `Saved (${count})`,
      travelModeTitle: 'Default Travel Mode',
      travelModeNone: 'Auto',
      scooterParkingTitle: 'Your Usual Off-Campus Scooter Lot',
      scooterParkingHint: 'Used when riding from inside CCU campus',
      scooterParkingUnset: 'Not set',
      cuisinesTitle: 'Favorite Cuisines',
      cuisinesHint: 'Boosts recommendations without hiding other spots',
      featuresTitle: 'Preferred Store Traits',
      featuresHint: 'Soft boost only — never hides unverified stores',
      budgetTitle: 'Target Budget (Soft Preference)',
      budgetHint: 'Keeps stores with TBD prices visible',
      maxTravelTitle: 'Preferred Travel Time (Soft)',
      maxTravelAny: 'Any',
      maxTravelWithin: (mins) => `≤ ${mins} min`,
      themeTitle: 'Appearance',
      themeSystem: 'System',
      themeLight: 'Light',
      themeDark: 'Dark',
      languageTitle: 'Language / 顯示語言',
      languageHint: 'Follows device language by default',
      languageSystem: 'System',
      privacyTitle: 'Privacy & Local Storage',
      privacyDesc:
        'Preferences and saved places stay strictly in your browser. No account, no search history tracking, and GPS or map-picked coordinates are never saved.',
      clearAllBtn: 'Clear All Local Data',
      clearConfirmPrompt: 'Clear all preferences & saved places?',
      cancelBtn: 'Cancel',
      confirmClearBtn: 'Clear All',
      resetDefaultsBtn: 'Reset',
      saveBtn: 'Save Preferences',
      favoritesEmptyTitle: 'No saved places yet',
      favoritesEmptyDesc:
        'Tap the heart icon on any restaurant card or detail page to build your own CCU food list.',
      filterFavoritesBtn: 'Filter Saved Only',
      clearFavoritesBtn: 'Clear Saved',
      locateOnMap: 'Show on Map',
      detailsLink: 'Details',
      removeFavoriteAria: (name) => `Remove ${name} from saved`,
    },
    radar: {
      dialogAria: 'Restaurant Radar Picker',
      closeAria: 'Close random picker',
      title: 'Spin a Random Place',
      subtitle: 'Picks one spot at random with equal odds from matching places',
      openNowOnly: 'Open now only',
      cuisineLabel: 'Cuisine',
      featuresLabel: 'Features',
      inheritedLabel: 'Copied from active filters (this spin only)',
      clearConditions: 'Clear filters',
      matchingCount: (count) => `${count} matching places`,
      noMatchesHint: 'No restaurants match these filters. Clear a few options and try again.',
      drawBtn: 'Pick One for Me',
      scanningStatus: (count) => `Scanning ${count} places...`,
      fallbackCaption: 'Position preview — restaurant card will appear after scan',
      searchTagPrefix: (q) => `Search “${q}”`,
      favoritesOnlyTag: 'Saved only',
      budgetTag: (amount, strict) => `${strict ? 'Strict ' : ''}≤ NT$${amount}`,
      editFiltersBtn: 'Edit filters',
      redrawBtn: 'Spin Again',
      restartRoundBtn: 'Start Over',
    },
    map: {
      regionAria: 'Map of restaurants around National Chung Cheng University',
      zoneBtnAria: (label) => `Current area: ${label}. Click to jump to a dining zone`,
      zoneMenuTitle: 'Jump to CCU Dining Area',
      travelBtnAria: (modeLabel) => `Travel mode: ${modeLabel}. Click to switch`,
      travelMenuTitle: 'Travel Mode',
      scooterParkingSection: 'Scooter Parking Lot',
      scooterParkingAuto: 'Auto (nearest outer lot ref.)',
      ebikeRuleNote: 'Campus brick walkways use walking/pushing speed per CCU rules',
      originBtnAria: (originLabel) => `Origin & GPS settings (Current: ${originLabel})`,
      originMenuTitle: 'Set Starting Point',
      useGps: 'Use Current GPS Location',
      locatingGps: 'Getting GPS location…',
      pickOnMap: 'Pick Point on Map',
      campusLandmarksTitle: 'CCU Campus Landmarks',
      pickingBanner: 'Tap anywhere on the map to set your starting point',
      cancelPicking: 'Cancel',
      gpsBannerPickBtn: 'Set Origin',
      dismissBannerAria: 'Dismiss location notice',
      outOfAreaTitle: 'Your location is outside the CCU routing area',
      outOfAreaSwitchGate: 'Switch to Main Gate',
      outOfAreaKeep: 'Keep Current',
      fallbackTitle: 'Map temporarily unavailable',
      fallbackDesc:
        'You can still search, filter, and browse full restaurant & menu details in the list.',
      fallbackRetry: 'Retry Map',
      fallbackSwitchList: 'Switch to Full List',
      pinChooserTitle: (count) => `${count} places at this spot`,
      pinChooserCloseAria: 'Close overlapping places picker',
      attributionAria: 'Map data sources and attribution',
    },
    sheet: {
      regionAria: 'Restaurant list bottom sheet',
      tapExpandAria: 'Drag up or tap to expand restaurant list',
      tapToggleAria: 'Drag or tap to switch between full list and map view',
      tapCollapseAria: 'Drag down or tap to return to split view',
      exploreSummary: (count) => `Explore ${count} places around CCU`,
      filteredSummary: (count) => `${count} matching places`,
      streetCombinedSummary: (mapCount, streetCount) =>
        `${mapCount} on map · ${streetCount} external map only`,
      listHeaderAll: (count) => `CCU Food List (${count})`,
      listHeaderFiltered: (shown, total) => `Results (${shown} / ${total})`,
      listHeaderStreetCombined: (mapCount, streetCount) =>
        `${mapCount} on map · ${streetCount} external only`,
      swipeBackMap: 'Swipe to map',
    },
    list: {
      originPrefix: (originLabel) => `From: ${originLabel}`,
      updatingRoute: 'Updating routes…',
      routeFallbackNotice: 'Road graph unavailable — showing rough estimates',
      retryRouteBtn: 'Retry',
      detailShort: 'Details',
      favoriteAddAria: (name) => `Save ${name}`,
      favoriteRemoveAria: (name) => `Unsave ${name}`,
      lateNightBadge: 'Late Night',
      emptyTitle: 'No restaurants match your filters',
      emptyClearAll: 'Reset All Filters',
      emptyRelaxQuery: 'Clear search keyword',
      emptyRelaxOpenNow: 'Include closed places',
      emptyRelaxBudget: 'Remove budget limit',
      emptyRelaxFavorites: 'Show all places (uncheck Saved Only)',
      emptyRelaxFilters: 'Relax filters',
      streetHeading: (count) => `External Map Listings (${count})`,
      streetDesc: 'Not pinned in-app yet — open directly in Google Maps.',
      streetOpenMap: 'Open Map',
    },
    quickPreview: {
      ariaLabel: (name) => `Quick preview for ${name}`,
      closeAria: 'Close quick preview',
      fromOrigin: (origin) => `From ${origin}`,
      updating: 'Updating',
      detailBtn: 'Details',
    },
    detail: {
      notFoundTitle: 'Restaurant not found',
      notFoundDesc:
        'This listing may not exist or the link is outdated. Head back to explore CCU food.',
      backToMap: 'Back to Map',
      backToList: 'Back',
      favoriteSaved: 'Saved',
      favoriteAdd: 'Save',
      priceSectionTitle: 'Typical Meal Cost (Per Person)',
      priceUnknownTitle: 'Price TBD',
      priceUnknownDesc: 'In-store price not verified yet — check menu photos below or on-site.',
      priceVerifiedBadge: 'In-Store Menu Ref.',
      locationSectionTitle: 'Location & Getting There',
      addressPending: 'Address TBD',
      travelUpdating: 'Recalculating route…',
      travelPending: 'Estimating travel time…',
      retryRoadGraph: 'Retry Road Network',
      includeOriginToggle: (origin) => `Include starting point (${origin}) in directions`,
      googleMapsNav: 'Google Maps Directions',
      openInGoogleMaps: 'View on Google Maps',
      mapsReviewNote: 'Pin shows approximate area — look for the Chinese signboard on site.',
      hoursSectionTitle: 'Opening Hours',
      hoursPending: 'Hours unverified',
      hoursConflictBadge: 'Needs Verification',
      todayBadge: 'Today',
      closedDay: 'Closed',
      menuSectionTitle: 'Menu & Dishes',
      menuEmpty: 'Full menu not digitized yet — check on-site menu or store page.',
      menuPhotoHeading: 'Store Menu Photos',
      menuPhotoTapHint: 'Tap a photo to zoom',
      menuPhotoCloseAria: 'Close menu photo viewer',
      menuPhotoZoomIn: 'Zoom in',
      menuPhotoZoomOut: 'Zoom out',
      menuPhotoReset: 'Reset zoom',
      menuPhotoError: 'Could not load menu photo',
      menuPhotoOldNotice: 'Menu photo is older — current items or prices may differ on-site.',
      contactSectionTitle: 'Contact & Ordering',
      phoneLabel: 'Phone',
      orderingLabel: 'Online Order',
      officialLabel: 'Official Page',
      contactEmpty: 'No public phone or online ordering link listed.',
      traitsSectionTitle: 'Cuisine & Store Traits',
      cuisineRowLabel: 'Cuisine',
      featuresRowLabel: 'Highlights',
      occasionsRowLabel: 'Good For',
      flavorsRowLabel: 'Flavor Profile',
      provenanceTitle: 'Data Sources & Verification',
      lastVerifiedLabel: (date) => `Last checked: ${date}`,
      stalenessWarning: 'Last verified over 90 days ago — hours or prices may have changed.',
      conflictNotesTitle: 'Verification Notes',
      originalSignboardLabel: 'Chinese Signboard',
    },
    routing: {
      modes: {
        walking: 'Walking',
        ebike: 'E-Bike',
        scooter: 'Scooter',
      },
      shortModes: {
        walking: 'Walk',
        ebike: 'E-Bike',
        scooter: 'Scooter',
      },
      approxMinutes: (mins) => `~${mins} min`,
      roughApproxMinutes: (mins) => `Est. ~${mins} min`,
      lessThanOneMin: '<1 min',
      straightRef: (dist) => `${dist} straight-line`,
      roughBadge: 'Rough Est.',
      straightBadge: 'Straight-line',
      prohibitedBadge: 'Restricted',
      unreachableBadge: 'No Route',
      pushingBadge: 'Incl. walk/push',
      transferBadge: 'Incl. parking',
      campusWalkOnly: 'Inside CCU campus — walking only per campus rules',
      noLegalRoute: 'No legal direct route for this vehicle',
      cannotCalculate: 'Route unavailable',
      gpsNotGrantedDefaultGate: 'Location off — showing routes from CCU Main Gate',
      gpsDenied: 'Location denied — keeping current origin',
      gpsTimeout: 'Location timed out — keeping current origin',
      gpsUnavailable: 'Location unavailable — pick a campus spot instead',
      gpsUnsupported: 'GPS location is not supported in this browser',
      gpsLowAccuracy: (meters) => `GPS accuracy ~±${meters}m — estimates are approximate`,
      legWalk: 'Walk',
      legEbikeRide: 'E-Bike ride',
      legEbikePush: 'Walk e-bike (campus)',
      legScooterRide: 'Scooter ride',
      legParkingBuffer: 'Park / pickup',
      legAccess: 'Street access',
    },
  },
};

export function getMessages(locale: ResolvedLocale): AppMessages {
  return MESSAGES[locale];
}

export function useMessages(): AppMessages {
  return MESSAGES[useLocale()];
}
