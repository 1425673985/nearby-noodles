// utils/noodle-service.js · V2.0 统一找面数据服务层（高德/腾讯双引擎 + 智能评分 + 多图解析）

const QQMapWX = require('../libs/qqmap-wx-jssdk.js')
const config = require('./config.js')
const md5 = require('./md5.js')

const qqmapsdk = new QQMapWX({
  key: config.TENCENT_MAP_KEY
})

// 面食品类关键词表（命中越靠前优先级越高）
const FOOD_KEYWORDS = [
  { k: ['牛肉面', '牛肉', '牛杂', '牛腩'], label: '牛肉面', img: 'beef', filterKey: '牛肉面' },
  { k: ['兰州', '拉面'], label: '兰州拉面', img: 'lanzhou', filterKey: '拉面' },
  { k: ['重庆', '小面', '豌杂'], label: '重庆小面', img: 'xiaomian', filterKey: '小面' },
  { k: ['刀削'], label: '刀削面', img: 'daoxiao', filterKey: '刀削面' },
  { k: ['油泼', 'biang', '陕西', '臊子'], label: '陕西面', img: 'daoxiao', filterKey: '陕西面' },
  { k: ['拌面', '燃面', '葱油', '干拌'], label: '拌面', img: 'regan', filterKey: '拌面' },
  { k: ['担担', '担坦'], label: '担担面', img: 'dandan', filterKey: '小面' },
  { k: ['热干'], label: '热干面', img: 'regan', filterKey: '拌面' },
  { k: ['炸酱'], label: '炸酱面', img: 'zhajiang', filterKey: '拌面' },
  { k: ['云吞', '馄饨', '抄手', '扁食'], label: '馄饨面', img: 'wonton', filterKey: '馄饨' },
  { k: ['螺蛳粉', '螺狮粉', '螺丝粉', '米线', '米粉', '河粉', '肠粉'], label: '粉面', img: 'mixian', filterKey: '粉面' },
  { k: ['荞面', '荞麦', '冷面'], label: '特色面', img: 'qiaomian', filterKey: '特色面' },
  { k: ['板面', '烩面', '焖面', '打卤面', '阳春面', '苏式', '浇头'], label: '特色面', img: 'default', filterKey: '特色面' }
]

// 快捷口味筛选标签
const QUICK_CATEGORIES = [
  { key: 'all', label: '全部' },
  { key: '牛肉面', label: '牛肉面' },
  { key: '拉面', label: '拉面' },
  { key: '小面', label: '小面' },
  { key: '拌面', label: '拌面' },
  { key: '刀削面', label: '刀削面' },
  { key: '粉面', label: '粉面' },
  { key: '馄饨', label: '馄饨' }
]

// 是否启用高德数据源
function useAmap() {
  return !!(config.AMAP_KEY && config.AMAP_KEY !== '你的高德Key')
}

function getProviderName() {
  return useAmap() ? '高德地图 Web 服务' : '腾讯位置服务'
}

// Haversine 直线距离（米）
function calculateDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) *
      Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

// 步行时间（约 75 米/分钟）
function calculateWalkingTime(distanceInMeters) {
  const mins = distanceInMeters / 75
  return mins < 1 ? 1 : Math.ceil(mins)
}

// 骑行时间（约 220 米/分钟）
function calculateCyclingTime(distanceInMeters) {
  const mins = distanceInMeters / 220
  return mins < 1 ? 1 : Math.ceil(mins)
}

// 格式化距离展示
function formatDistance(meters) {
  const d = Math.round(meters || 0)
  if (d >= 1000) {
    return `${(d / 1000).toFixed(1)}km`
  }
  return `${d}m`
}

// 识别面食品类
function resolveFood(name, category) {
  const text = `${name || ''} ${category || ''}`
  for (const item of FOOD_KEYWORDS) {
    if (item.k.some((word) => text.indexOf(word) !== -1)) {
      return { label: item.label, img: item.img, filterKey: item.filterKey }
    }
  }
  return { label: '面馆', img: 'default', filterKey: '面馆' }
}

// 构建兜底门脸图
function buildHeroImage(imgKey, lat, lng) {
  if (config.ENABLE_STREETVIEW && lat && lng && config.TENCENT_MAP_KEY && config.TENCENT_MAP_KEY !== '你的腾讯地图Key') {
    return `https://apis.map.qq.com/ws/streetview/v1/image?size=750*420&radius=150&location=${lat},${lng}&key=${config.TENCENT_MAP_KEY}`
  }
  return `/images/food/${imgKey}.jpg`
}

// 计算营业状态（支持跨午夜，如 18:00-02:00）
function computeOpenStatus(openTime) {
  if (!openTime) {
    return { text: '', closed: false, detail: '' }
  }
  if (openTime.indexOf('24小时') !== -1) {
    return { text: '24h营业', closed: false, detail: '24小时营业' }
  }
  const ranges = openTime.match(/\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/g)
  if (!ranges || ranges.length === 0) {
    return { text: '', closed: false, detail: openTime }
  }
  const now = new Date()
  const cur = now.getHours() * 60 + now.getMinutes()
  const toMin = (hhmm) => {
    const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10))
    return h * 60 + m
  }
  for (const r of ranges) {
    const parts = r.split('-')
    const start = toMin(parts[0].trim())
    const end = toMin(parts[1].trim())
    if (end >= start) {
      if (cur >= start && cur <= end) {
        return { text: '营业中', closed: false, detail: ranges.join(' / ') }
      }
    } else {
      // 跨夜营业（如 18:00-02:00）
      if (cur >= start || cur <= end) {
        return { text: '营业中', closed: false, detail: ranges.join(' / ') }
      }
    }
  }
  return { text: '已打烊', closed: true, detail: ranges.join(' / ') }
}

// 综合推荐分算法（0 - 100）：综合距离、评分、营业状态、有实景图、性价比
function computeRecommendScore(item) {
  let score = 50
  // 距离加分（越近越高，最高 +28）
  const dist = item.distance || 0
  if (dist <= 300) score += 28
  else if (dist <= 600) score += 23
  else if (dist <= 1000) score += 18
  else if (dist <= 1800) score += 12
  else if (dist <= 3000) score += 6

  // 评分加分（最高 +22）
  if (item.ratingNum > 0) {
    score += Math.min(22, Math.max(0, (item.ratingNum - 3.0) * 11))
  }

  // 营业状态：明确打烊大幅降权，营业中小幅加分
  if (item.openClosed) {
    score -= 25
  } else if (item.openText) {
    score += 4
  }

  // 有真实门店图与招牌菜信息加分
  if (item.photos && item.photos.length > 0) score += 3
  if (item.signature && item.signature.length > 0) score += 2

  return Math.max(10, Math.min(99, Math.round(score)))
}

// 高德 POI 标准化
function normalizeAmapPoi(poi) {
  const pick = (v) => (v === undefined || v === null || Array.isArray(v) ? '' : String(v))
  let lat, lng
  if (typeof poi.location === 'string' && poi.location.indexOf(',') !== -1) {
    const arr = poi.location.split(',')
    lng = parseFloat(arr[0])
    lat = parseFloat(arr[1])
  }
  const biz = poi.biz_ext || {}
  // 提取全部 https 门店实景图（最多 6 张）
  const photos = Array.isArray(poi.photos)
    ? poi.photos
        .map((p) => (p && p.url ? String(p.url) : ''))
        .filter((u) => u.indexOf('https://') === 0 || u.indexOf('http://') === 0)
        .map((u) => u.replace(/^http:\/\//, 'https://'))
        .slice(0, 6)
    : []

  const signRaw = pick(poi.atag) || pick(poi.tag) || pick(poi.keytag)
  const signature = signRaw
    ? signRaw
        .split(/[,，;；、]/)
        .map((s) => s.trim())
        .filter((s) => s && s.length <= 12)
        .slice(0, 4)
    : []

  return {
    id: pick(poi.id),
    title: pick(poi.name),
    location: lat && lng ? { lat, lng } : undefined,
    _distance: poi.distance ? parseFloat(poi.distance) : 0,
    address: pick(poi.address) || pick(poi.adname),
    tel: pick(poi.tel),
    category: pick(poi.type),
    rating: pick(biz.rating),
    cost: pick(biz.cost),
    signature,
    openTime: pick(biz.open_time) || pick(biz.opentime2),
    photos,
    amapPhoto: photos[0] || ''
  }
}

// 统一处理每家面馆数据
function processRestaurantData(restaurant, userLocation) {
  let lat, lng
  if (restaurant.location) {
    if (typeof restaurant.location === 'string') {
      const arr = restaurant.location.split(',')
      lat = parseFloat(arr[0])
      lng = parseFloat(arr[1])
    } else if (restaurant.location.lat && restaurant.location.lng) {
      lat = parseFloat(restaurant.location.lat)
      lng = parseFloat(restaurant.location.lng)
    }
  }
  if (!lat || !lng) {
    lat = userLocation.latitude
    lng = userLocation.longitude
  }

  let distance = restaurant._distance || 0
  if (!distance) {
    distance = calculateDistance(userLocation.latitude, userLocation.longitude, lat, lng)
  }
  distance = Math.round(distance)

  const name = restaurant.title || restaurant.name || '未知面馆'
  const address = restaurant.address || (restaurant.ad_info && restaurant.ad_info.adname) || '地址未知'
  const walkingTime = calculateWalkingTime(distance)
  const cyclingTime = calculateCyclingTime(distance)
  const food = resolveFood(name, restaurant.category)
  const photos = Array.isArray(restaurant.photos) ? restaurant.photos : []
  const amapPhoto = restaurant.amapPhoto || photos[0] || ''
  const foodImage = amapPhoto || buildHeroImage(food.img, lat, lng)

  const ratingNum = restaurant.rating ? parseFloat(restaurant.rating) : 0
  const costNum = restaurant.cost ? parseFloat(restaurant.cost) : 0
  const signature = Array.isArray(restaurant.signature) ? restaurant.signature : []
  const openStatus = computeOpenStatus(restaurant.openTime || '')

  const item = {
    id: restaurant.id || restaurant._id || `${name}_${lat.toFixed(4)}`,
    name,
    address,
    location: { lat, lng },
    distance,
    distanceText: formatDistance(distance),
    walkingTime,
    cyclingTime,
    tel: restaurant.tel || restaurant.phone || '',
    category: food.label,
    filterKey: food.filterKey,
    foodImage,
    photos: photos.length ? photos : [],
    hasRealPhoto: !!amapPhoto,
    rating: ratingNum > 0 ? ratingNum.toFixed(1) : '',
    ratingNum,
    cost: costNum > 0 ? Math.round(costNum) : '',
    costNum,
    signature,
    openTime: openStatus.detail || restaurant.openTime || '',
    openText: openStatus.text,
    openClosed: openStatus.closed
  }

  item.score = computeRecommendScore(item)
  return item
}

// 为地图生成多店标记（当前选中高亮，其余小气泡可点击切换）
function buildMapMarkers(list, activeShop) {
  if (!Array.isArray(list) || list.length === 0) return []
  const activeKey = activeShop ? String(activeShop.id || activeShop.name) : ''
  // 地图最多展示 15 个点位，确保流畅且不拥挤
  let displayList = list.slice(0, 15)
  if (activeShop && !displayList.some((s) => String(s.id || s.name) === activeKey)) {
    displayList = [activeShop].concat(displayList.slice(0, 14))
  }

  return displayList.map((shop, idx) => {
    const isActive = String(shop.id || shop.name) === activeKey
    const shortName = shop.name.length > 7 ? `${shop.name.slice(0, 7)}…` : shop.name
    return {
      id: idx + 1,
      shopId: String(shop.id || shop.name),
      latitude: shop.location.lat,
      longitude: shop.location.lng,
      width: isActive ? 34 : 24,
      height: isActive ? 34 : 24,
      zIndex: isActive ? 99 : 10 + (15 - idx),
      title: shop.name,
      callout: isActive
        ? {
            content: `🍜 步行${shop.walkingTime}分钟`,
            color: '#ffffff',
            fontSize: 13,
            borderRadius: 16,
            bgColor: '#ff6b35',
            padding: 8,
            textAlign: 'center',
            display: 'ALWAYS'
          }
        : {
            content: shortName,
            color: '#3a3a3e',
            fontSize: 11,
            borderRadius: 12,
            bgColor: '#ffffff',
            borderColor: '#eceae6',
            borderWidth: 1,
            padding: 5,
            textAlign: 'center',
            display: 'ALWAYS'
          }
    }
  })
}

// 执行附近面馆搜索（返回 Promise<Array<Shop>>）
function searchNearby(location, options = {}) {
  const radius = options.radius || config.SEARCH_RADIUS || 3000
  const keyword = (options.keyword || config.SEARCH_KEYWORD || '面馆').trim()

  return new Promise((resolve, reject) => {
    if (useAmap()) {
      const params = {
        key: config.AMAP_KEY,
        location: `${location.longitude},${location.latitude}`,
        keywords: keyword,
        types: '050000',
        radius,
        offset: 25,
        page: 1,
        extensions: 'all'
      }
      if (config.AMAP_SECRET) {
        const signStr = Object.keys(params)
          .sort()
          .map((k) => `${k}=${params[k]}`)
          .join('&')
        params.sig = md5(signStr + config.AMAP_SECRET)
      }
      wx.request({
        url: 'https://restapi.amap.com/v3/place/around',
        method: 'GET',
        data: params,
        success: (res) => {
          const data = res.data || {}
          if (data.status === '1' && Array.isArray(data.pois)) {
            const list = data.pois
              .map((poi) => normalizeAmapPoi(poi))
              .map((item) => processRestaurantData(item, location))
              .sort((a, b) => a.distance - b.distance)
            resolve(list)
          } else if (data.infocode === '10003' || /CUQPS|DAILY|LIMIT|QUOTA/i.test(data.info || '')) {
            reject({ status: 121, message: '今日地图服务额度已用完，请明天再试，或在控制台更换/升级地图 Key' })
          } else {
            reject({ message: data.info || '搜索面馆失败' })
          }
        },
        fail: (err) => reject(err)
      })
    } else {
      qqmapsdk.search({
        keyword,
        location: {
          latitude: location.latitude,
          longitude: location.longitude
        },
        radius,
        page_size: 20,
        success: (res) => {
          const raw = res.data || []
          const list = raw
            .map((item) => processRestaurantData(item, location))
            .sort((a, b) => a.distance - b.distance)
          resolve(list)
        },
        fail: (err) => reject(err)
      })
    }
  })
}

// 计算综合候选池（用于首页推荐与「换一家」）
function buildCandidates(list) {
  if (!Array.isArray(list) || list.length === 0) return []
  const openList = list.filter((s) => !s.openClosed)
  const source = openList.length >= 3 ? openList : list

  const near = source
    .slice()
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 4)
    .map((r) => Object.assign({}, r, { highlight: 'distance', highlightText: '离你最近' }))

  const rated = source
    .filter((r) => r.ratingNum > 0)
    .sort((a, b) => b.ratingNum - a.ratingNum || a.distance - b.distance)
    .slice(0, 4)
    .map((r) => Object.assign({}, r, { highlight: 'rating', highlightText: '高分优选' }))

  const topScore = source
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((r) => Object.assign({}, r, { highlight: 'score', highlightText: '综合推荐' }))

  const pool = []
  const seen = {}
  topScore.concat(near, rated).forEach((r) => {
    const k = String(r.id || r.name)
    if (k && !seen[k]) {
      seen[k] = 1
      pool.push(r)
    }
  })
  return pool.slice(0, 10)
}

// ============ 高德真实街道步行路径规划（带内存缓存） ============
const _routeCache = {}

function parseAmapPolyline(steps) {
  const points = []
  if (!Array.isArray(steps)) return points
  steps.forEach((step) => {
    if (!step || !step.polyline) return
    const pairs = String(step.polyline).split(';')
    pairs.forEach((pair) => {
      const [lngStr, latStr] = pair.split(',')
      const lng = parseFloat(lngStr)
      const lat = parseFloat(latStr)
      if (!isNaN(lat) && !isNaN(lng)) {
        const last = points[points.length - 1]
        if (!last || last.latitude !== lat || last.longitude !== lng) {
          points.push({ latitude: lat, longitude: lng })
        }
      }
    })
  })
  return points
}

function getWalkingRoute(origin, dest) {
  if (!useAmap() || !origin || !dest) {
    return Promise.resolve(null)
  }
  const oStr = `${Number(origin.longitude).toFixed(6)},${Number(origin.latitude).toFixed(6)}`
  const dStr = `${Number(dest.lng).toFixed(6)},${Number(dest.lat).toFixed(6)}`
  const cacheKey = `${oStr}->${dStr}`
  if (_routeCache[cacheKey]) {
    return Promise.resolve(_routeCache[cacheKey])
  }

  return new Promise((resolve) => {
    const params = {
      key: config.AMAP_KEY,
      origin: oStr,
      destination: dStr
    }
    if (config.AMAP_SECRET) {
      const signStr = Object.keys(params)
        .sort()
        .map((k) => `${k}=${params[k]}`)
        .join('&')
      params.sig = md5(signStr + config.AMAP_SECRET)
    }
    wx.request({
      url: 'https://restapi.amap.com/v3/direction/walking',
      method: 'GET',
      data: params,
      success: (res) => {
        const data = res.data || {}
        const path = data.route && Array.isArray(data.route.paths) && data.route.paths[0]
        if (data.status === '1' && path) {
          const points = parseAmapPolyline(path.steps)
          if (points.length >= 2) {
            const distance = Math.round(parseFloat(path.distance) || 0)
            const durationSec = parseFloat(path.duration) || 0
            const durationMin = Math.max(1, Math.ceil(durationSec / 60))
            const result = {
              points,
              distance,
              distanceText: formatDistance(distance),
              durationMin,
              isRealRoute: true
            }
            _routeCache[cacheKey] = result
            resolve(result)
            return
          }
        }
        resolve(null)
      },
      fail: () => resolve(null)
    })
  })
}

// ============ 用餐时段智能场景提示 ============
function getMealContext() {
  const now = new Date()
  const h = now.getHours()
  const m = now.getMinutes()
  const mins = h * 60 + m

  if (mins >= 330 && mins < 600) {
    return { badge: '☀️ 早餐时间', tip: '早起一碗热汤面，开启元气一天', isLateNight: false }
  }
  if (mins >= 660 && mins < 840) {
    return { badge: '🍜 午餐饭点', tip: '午休快选 · 步行 10 分钟内快速嗦面', isLateNight: false }
  }
  if (mins >= 840 && mins < 1020) {
    return { badge: '🌤️ 午后加餐', tip: '避开饭点高峰，轻松吃碗好面', isLateNight: false }
  }
  if (mins >= 1020 && mins < 1260) {
    return { badge: '🌇 晚餐时光', tip: '下班慰劳自己，看看附近高分面馆', isLateNight: false }
  }
  return { badge: '🌙 深夜食堂', tip: '夜宵时段 · 建议开启「营业中」防跑空', isLateNight: true }
}

// ============ 约饭直达分享深链接编解码 ============
function encodeShareQuery(shop) {
  if (!shop || !shop.location) return ''
  const payload = {
    id: shop.id || '',
    n: shop.name || '',
    lat: Number(shop.location.lat).toFixed(6),
    lng: Number(shop.location.lng).toFixed(6),
    a: (shop.address || '').slice(0, 60),
    c: shop.category || '面馆',
    r: shop.rating || '',
    p: shop.cost || '',
    t: (shop.tel || '').split(/[;,，；]/)[0].trim()
  }
  return `shareShop=${encodeURIComponent(JSON.stringify(payload))}`
}

function decodeShareOptions(options, userLocation) {
  if (!options || !options.shareShop) return null
  try {
    const raw = JSON.parse(decodeURIComponent(options.shareShop))
    if (!raw || !raw.n || !raw.lat || !raw.lng) return null
    const lat = parseFloat(raw.lat)
    const lng = parseFloat(raw.lng)
    const loc = userLocation || { latitude: lat, longitude: lng }
    const dist = userLocation ? Math.round(calculateDistance(loc.latitude, loc.longitude, lat, lng)) : 0
    const food = resolveFood(raw.n, raw.c)
    const ratingNum = raw.r ? parseFloat(raw.r) : 0
    const costNum = raw.p ? parseFloat(raw.p) : 0
    const shop = {
      id: raw.id || `share_${raw.n}`,
      name: raw.n,
      address: raw.a || '点击导航查看详细地址',
      location: { lat, lng },
      distance: dist,
      distanceText: formatDistance(dist),
      walkingTime: calculateWalkingTime(dist),
      cyclingTime: calculateCyclingTime(dist),
      tel: raw.t || '',
      category: raw.c || food.label,
      filterKey: food.filterKey,
      foodImage: `/images/food/${food.img}.jpg`,
      photos: [],
      hasRealPhoto: false,
      rating: ratingNum > 0 ? ratingNum.toFixed(1) : '',
      ratingNum,
      cost: costNum > 0 ? Math.round(costNum) : '',
      costNum,
      signature: [],
      openTime: '',
      openText: '',
      openClosed: false,
      highlight: 'score',
      highlightText: '好友约饭'
    }
    shop.score = computeRecommendScore(shop)
    return shop
  } catch (e) {
    console.warn('解析分享面馆参数失败', e)
    return null
  }
}

module.exports = {
  QUICK_CATEGORIES,
  useAmap,
  getProviderName,
  calculateDistance,
  calculateWalkingTime,
  calculateCyclingTime,
  formatDistance,
  resolveFood,
  computeOpenStatus,
  computeRecommendScore,
  buildMapMarkers,
  buildCandidates,
  searchNearby,
  getWalkingRoute,
  getMealContext,
  encodeShareQuery,
  decodeShareOptions
}
