// utils/store.js · V2.0 本地持久化管理（收藏、打卡足迹、偏好设置）

const KEYS = {
  FAVORITES: 'noodles_v2_favorites', // { [id]: { ...shopSnapshot, savedAt } }
  CHECKINS: 'noodles_v2_checkins',   // [{ id, name, category, address, rating, cost, foodImage, location, checkedAt }]
  BLOCKED: 'noodles_v2_blocked',     // { [id]: { ...shopSnapshot, blockedAt } }
  PREFS: 'noodles_v2_prefs',         // { radius, onlyOpen, keywordHistory }
  LEGACY_LIKES: 'liked_shops'        // 兼容 V1 点赞数据
}

const DEFAULT_PREFS = {
  radius: 3000,
  onlyOpen: false,
  keywordHistory: []
}

function shopKey(shop) {
  return (shop && (shop.id || shop.name)) ? String(shop.id || shop.name) : ''
}

function makeSnapshot(shop) {
  if (!shop) return null
  return {
    id: shop.id || '',
    name: shop.name || '未知面馆',
    address: shop.address || '',
    location: shop.location || null,
    distance: shop.distance || 0,
    walkingTime: shop.walkingTime || 1,
    cyclingTime: shop.cyclingTime || 1,
    tel: shop.tel || '',
    category: shop.category || '面馆',
    foodImage: shop.foodImage || '',
    photos: Array.isArray(shop.photos) ? shop.photos.slice(0, 6) : [],
    rating: shop.rating || '',
    ratingNum: shop.ratingNum || 0,
    cost: shop.cost || '',
    costNum: shop.costNum || 0,
    signature: Array.isArray(shop.signature) ? shop.signature.slice(0, 4) : [],
    openTime: shop.openTime || '',
    openText: shop.openText || '',
    openClosed: !!shop.openClosed,
    score: shop.score || 0
  }
}

// ============ 收藏（想吃 / 喜欢） ============
function getFavoritesMap() {
  try {
    return wx.getStorageSync(KEYS.FAVORITES) || {}
  } catch (e) {
    return {}
  }
}

function getFavoritesList() {
  const map = getFavoritesMap()
  return Object.keys(map)
    .map((k) => map[k])
    .filter((item) => item && item.name)
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
}

function isFavorite(shop) {
  const key = shopKey(shop)
  if (!key) return false
  const map = getFavoritesMap()
  if (map[key]) return true
  // 兼容 V1 点赞记录
  try {
    const legacy = wx.getStorageSync(KEYS.LEGACY_LIKES) || {}
    return !!legacy[key]
  } catch (e) {
    return false
  }
}

function toggleFavorite(shop) {
  const key = shopKey(shop)
  if (!key) return false
  const map = getFavoritesMap()
  let liked = false

  if (map[key]) {
    delete map[key]
    liked = false
  } else {
    const snap = makeSnapshot(shop)
    snap.savedAt = Date.now()
    map[key] = snap
    liked = true
  }

  try {
    wx.setStorageSync(KEYS.FAVORITES, map)
    // 同步清理旧版 key，防止状态冲突
    const legacy = wx.getStorageSync(KEYS.LEGACY_LIKES) || {}
    if (legacy[key]) {
      delete legacy[key]
      wx.setStorageSync(KEYS.LEGACY_LIKES, legacy)
    }
  } catch (e) {
    console.error('保存收藏失败', e)
  }

  return liked
}

function removeFavoriteByKey(key) {
  if (!key) return
  const map = getFavoritesMap()
  if (map[key]) {
    delete map[key]
    try {
      wx.setStorageSync(KEYS.FAVORITES, map)
    } catch (e) {}
  }
}

// ============ 吃面打卡足迹 ============
function getCheckins() {
  try {
    const list = wx.getStorageSync(KEYS.CHECKINS)
    return Array.isArray(list) ? list : []
  } catch (e) {
    return []
  }
}

function isCheckedInToday(shop) {
  const key = shopKey(shop)
  if (!key) return false
  const today = new Date().toDateString()
  return getCheckins().some(
    (c) => shopKey(c) === key && new Date(c.checkedAt || 0).toDateString() === today
  )
}

function getCheckinCount(shop) {
  const key = shopKey(shop)
  if (!key) return 0
  return getCheckins().filter((c) => shopKey(c) === key).length
}

function addCheckin(shop) {
  const snap = makeSnapshot(shop)
  if (!snap) return null
  const record = Object.assign({}, snap, {
    checkedAt: Date.now(),
    checkinId: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  })
  const list = getCheckins()
  list.unshift(record)
  // 最多保留 100 条足迹
  const trimmed = list.slice(0, 100)
  try {
    wx.setStorageSync(KEYS.CHECKINS, trimmed)
  } catch (e) {
    console.error('保存打卡记录失败', e)
  }
  return record
}

function clearCheckins() {
  try {
    wx.setStorageSync(KEYS.CHECKINS, [])
  } catch (e) {}
}

// ============ 避雷 / 不想看名单 ============
function getBlockedMap() {
  try {
    return wx.getStorageSync(KEYS.BLOCKED) || {}
  } catch (e) {
    return {}
  }
}

function getBlockedList() {
  const map = getBlockedMap()
  return Object.keys(map)
    .map((k) => map[k])
    .filter((item) => item && item.name)
    .sort((a, b) => (b.blockedAt || 0) - (a.blockedAt || 0))
}

function isBlocked(shop) {
  const key = shopKey(shop)
  if (!key) return false
  return !!getBlockedMap()[key]
}

function blockShop(shop) {
  const key = shopKey(shop)
  if (!key) return false
  const map = getBlockedMap()
  const snap = makeSnapshot(shop)
  snap.blockedAt = Date.now()
  map[key] = snap
  try {
    wx.setStorageSync(KEYS.BLOCKED, map)
  } catch (e) {
    console.error('保存避雷名单失败', e)
  }
  return true
}

function unblockShop(key) {
  if (!key) return
  const map = getBlockedMap()
  if (map[key]) {
    delete map[key]
    try {
      wx.setStorageSync(KEYS.BLOCKED, map)
    } catch (e) {}
  }
}

// ============ 偏好设置 ============
function getPrefs() {
  try {
    const saved = wx.getStorageSync(KEYS.PREFS) || {}
    return Object.assign({}, DEFAULT_PREFS, saved)
  } catch (e) {
    return Object.assign({}, DEFAULT_PREFS)
  }
}

function updatePrefs(patch) {
  const next = Object.assign({}, getPrefs(), patch)
  try {
    wx.setStorageSync(KEYS.PREFS, next)
  } catch (e) {
    console.error('保存偏好失败', e)
  }
  return next
}

function addSearchHistory(keyword) {
  const kw = (keyword || '').trim()
  if (!kw || kw === '面馆') return
  const prefs = getPrefs()
  const history = [kw].concat((prefs.keywordHistory || []).filter((k) => k !== kw)).slice(0, 8)
  updatePrefs({ keywordHistory: history })
}

// ============ 统计看板数据 ============
function getStats() {
  const favorites = getFavoritesList()
  const checkins = getCheckins()
  const uniqueShops = {}
  const categoryCount = {}
  checkins.forEach((c) => {
    const k = shopKey(c)
    if (k) uniqueShops[k] = 1
    const cat = c.category || '面馆'
    categoryCount[cat] = (categoryCount[cat] || 0) + 1
  })
  let topCategory = '暂无'
  let maxCount = 0
  Object.keys(categoryCount).forEach((cat) => {
    if (categoryCount[cat] > maxCount) {
      maxCount = categoryCount[cat]
      topCategory = cat
    }
  })
  return {
    favoriteCount: favorites.length,
    checkinCount: checkins.length,
    uniqueShopCount: Object.keys(uniqueShops).length,
    topCategory
  }
}

module.exports = {
  shopKey,
  makeSnapshot,
  getFavoritesMap,
  getFavoritesList,
  isFavorite,
  toggleFavorite,
  removeFavoriteByKey,
  getCheckins,
  isCheckedInToday,
  getCheckinCount,
  addCheckin,
  clearCheckins,
  getBlockedMap,
  getBlockedList,
  isBlocked,
  blockShop,
  unblockShop,
  getPrefs,
  updatePrefs,
  addSearchHistory,
  getStats
}
