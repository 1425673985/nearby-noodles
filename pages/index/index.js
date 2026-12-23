// pages/index/index.js · V2.0 全屏多店地图 + 搜索筛选 + 选点找面 + 收藏打卡 + 吃面盲盒
const noodleService = require('../../utils/noodle-service.js')
const store = require('../../utils/store.js')

Page({
  data: {
    loading: false,
    hasLocationAuth: false,
    error: null,

    // 定位与搜索
    userLocation: null,       // 当前搜索中心（本人定位或选点）
    myRealLocation: null,     // 本人真实定位
    locationLabel: '当前位置',
    isCustomLocation: false,
    searchKeyword: '',
    categories: noodleService.QUICK_CATEGORIES,
    activeCategory: 'all',
    onlyOpen: false,

    // 列表与当前展示面馆
    allList: [],
    filteredList: [],
    candidates: [],
    restaurant: null,
    mapMarkers: [],
    polyline: [],
    mapLongitude: 0,
    mapLatitude: 0,
    mapScale: 16,

    // 卡片交互状态
    foodImgError: false,
    liked: false,
    checkedToday: false,
    checkinCount: 0,
    favoriteCount: 0,
    sheetExpanded: false,
    isRealRoute: false,
    fromShareShop: false,
    mealContext: {},

    // 吃面盲盒
    showGacha: false,
    gachaSpinning: false,
    gachaResult: null
  },

  onLoad(options) {
    const prefs = store.getPrefs()
    this._incomingShareOptions = options && options.shareShop ? options : null
    this._lastShakeAt = 0
    this.setData({
      onlyOpen: !!prefs.onlyOpen,
      favoriteCount: store.getFavoritesList().length,
      mealContext: noodleService.getMealContext()
    })
    this.mapContext = null
    this.checkLocationAuth()
  },

  onHide() {
    this.stopShakeListener()
  },

  onUnload() {
    this.stopShakeListener()
    if (this._gachaTimer) {
      clearInterval(this._gachaTimer)
      this._gachaTimer = null
    }
  },

  onShow() {
    const app = getApp()
    this.startShakeListener()
    this.setData({
      favoriteCount: store.getFavoritesList().length,
      mealContext: noodleService.getMealContext()
    })

    // 若在「我的」页面修改了搜索半径或移出避雷，刷新列表
    if (app.globalData.needRefresh && this.data.userLocation) {
      app.globalData.needRefresh = false
      const prefs = store.getPrefs()
      this.setData({ onlyOpen: !!prefs.onlyOpen })
      this.searchNearbyRestaurants(this.data.userLocation)
      return
    }

    // 同步当前展示店铺的收藏/打卡状态
    if (this.data.restaurant) {
      this.syncShopUserState(this.data.restaurant)
    }

    // 从排行页或足迹页选店返回时，切换展示
    this.applyPendingShop()
  },

  // 分享给好友（V2.0 约饭直达深链接）
  onShareAppMessage() {
    const shop = this.data.restaurant
    if (shop) {
      const query = noodleService.encodeShareQuery(shop)
      return {
        title: `一起去嗦面！推荐「${shop.name}」（步行${shop.walkingTime}分钟${shop.rating ? ' · ★' + shop.rating : ''}）`,
        path: query ? `/pages/index/index?${query}` : '/pages/index/index'
      }
    }
    return {
      title: '附近寻面 V2.0 · 走几步，就有一碗好面',
      path: '/pages/index/index'
    }
  },

  // 分享到朋友圈
  onShareTimeline() {
    const shop = this.data.restaurant
    return {
      title: shop ? `附近寻面推荐：${shop.name}（步行${shop.walkingTime}分钟）` : '附近寻面 V2.0 · 发现身边好面馆'
    }
  },

  noop() {},

  // 同步当前店铺的收藏与打卡状态
  syncShopUserState(shop) {
    if (!shop) return
    this.setData({
      liked: store.isFavorite(shop),
      checkedToday: store.isCheckedInToday(shop),
      checkinCount: store.getCheckinCount(shop),
      favoriteCount: store.getFavoritesList().length
    })
  },

  // 应用从排行页 / 我的足迹页选中的面馆
  applyPendingShop() {
    const app = getApp()
    const shop = app.globalData && app.globalData.pendingShop
    if (!shop) return
    app.globalData.pendingShop = null

    const list = this.data.filteredList.length ? this.data.filteredList : (app.globalData.nearbyList || [])
    let candidates = noodleService.buildCandidates(list)
    const key = store.shopKey(shop)
    if (!candidates.some((c) => store.shopKey(c) === key)) {
      candidates = [shop].concat(candidates).slice(0, 10)
    }

    this.selectRestaurant(shop, list, candidates)
  },

  // 检查定位授权
  checkLocationAuth() {
    wx.getSetting({
      success: (res) => {
        if (res.authSetting['scope.userLocation']) {
          this.setData({ hasLocationAuth: true })
          this.getUserLocation()
        } else {
          this.setData({ hasLocationAuth: false })
        }
      }
    })
  },

  requestLocationAuth() {
    wx.authorize({
      scope: 'scope.userLocation',
      success: () => {
        this.setData({ hasLocationAuth: true })
        this.getUserLocation()
      },
      fail: () => {
        wx.showModal({
          title: '需要位置权限',
          content: '开启定位后才能为你查找附近的面馆，请在设置中开启',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) {
              wx.openSetting({
                success: (settingRes) => {
                  if (settingRes.authSetting['scope.userLocation']) {
                    this.setData({ hasLocationAuth: true })
                    this.getUserLocation()
                  }
                }
              })
            }
          }
        })
      }
    })
  },

  // 获取本人真实位置
  getUserLocation() {
    this.setData({ loading: true, error: null })
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        const location = { latitude: res.latitude, longitude: res.longitude }
        this.setData({
          userLocation: location,
          myRealLocation: location,
          locationLabel: '当前位置',
          isCustomLocation: false
        })
        const app = getApp()
        app.globalData.location = location
        app.globalData.userLocation = location
        app.globalData.locationLabel = '当前位置'
        this.searchNearbyRestaurants(location)
      },
      fail: (err) => {
        console.error('获取位置失败', err)
        this.setData({
          loading: false,
          error: '获取位置失败，请检查系统定位与小程序权限'
        })
      }
    })
  },

  // V2.0 新功能：地图选点找面（搜公司、车站或任意商圈附近）
  chooseSearchLocation() {
    const loc = this.data.userLocation
    wx.chooseLocation({
      latitude: loc ? loc.latitude : undefined,
      longitude: loc ? loc.longitude : undefined,
      success: (res) => {
        if (!res.latitude || !res.longitude) return
        const customLoc = { latitude: res.latitude, longitude: res.longitude }
        const label = (res.name || res.address || '已选位置').slice(0, 10)
        this.setData({
          userLocation: customLoc,
          locationLabel: label,
          isCustomLocation: true,
          activeCategory: 'all'
        })
        const app = getApp()
        app.globalData.userLocation = customLoc
        app.globalData.locationLabel = label
        this.searchNearbyRestaurants(customLoc)
      },
      fail: () => {}
    })
  },

  // 回到我的真实定位
  resetToMyLocation() {
    if (this.data.myRealLocation) {
      this.setData({
        userLocation: this.data.myRealLocation,
        locationLabel: '当前位置',
        isCustomLocation: false
      })
      getApp().globalData.userLocation = this.data.myRealLocation
      getApp().globalData.locationLabel = '当前位置'
      this.searchNearbyRestaurants(this.data.myRealLocation)
    } else {
      this.getUserLocation()
    }
  },

  // 执行附近面馆搜索
  searchNearbyRestaurants(location, customKeyword) {
    if (this._searching) return
    this._searching = true

    const prefs = store.getPrefs()
    const kw = (customKeyword !== undefined ? customKeyword : this.data.searchKeyword).trim() || '面馆'

    this.setData({ loading: true, error: null })

    noodleService
      .searchNearby(location, {
        radius: prefs.radius || 3000,
        keyword: kw
      })
      .then((list) => {
        this._searching = false
        if (!list || list.length === 0) {
          this.setData({
            loading: false,
            allList: [],
            filteredList: [],
            restaurant: this.data.restaurant,
            error: `附近 ${(prefs.radius || 3000) / 1000}km 内没有找到「${kw}」相关面馆`
          })
          if (this.data.restaurant) {
            wx.showToast({ title: `未找到「${kw}」`, icon: 'none' })
          }
          return
        }

        const app = getApp()
        app.globalData.nearbyList = list
        app.globalData.userLocation = location

        this.setData({ allList: list, loading: false, error: null })
        this.applyFilters(list)
      })
      .catch((err) => {
        this._searching = false
        console.error('搜索面馆失败', err)
        const msg = (err && err.message) || '搜索面馆失败，请稍后重试'
        this.setData({
          loading: false,
          error: this.data.restaurant ? null : msg
        })
        if (this.data.restaurant) {
          wx.showToast({ title: msg, icon: 'none' })
        }
      })
  },

  // 按当前品类、避雷名单与「仅营业中」过滤列表并更新地图
  applyFilters(sourceList) {
    const all = sourceList || this.data.allList || []
    const { activeCategory, onlyOpen } = this.data

    // 先过滤掉用户避雷的面馆
    let baseList = all.filter((s) => !store.isBlocked(s))
    if (baseList.length === 0) {
      baseList = all.slice()
    }

    let filtered = baseList.slice()
    if (activeCategory !== 'all') {
      filtered = filtered.filter(
        (s) => s.filterKey === activeCategory || (s.category && s.category.indexOf(activeCategory) !== -1) || (s.name && s.name.indexOf(activeCategory) !== -1)
      )
    }
    if (onlyOpen) {
      filtered = filtered.filter((s) => !s.openClosed)
    }

    if (filtered.length === 0) {
      wx.showToast({ title: '该筛选条件下暂无面馆，已为你展示全部', icon: 'none' })
      filtered = baseList.slice()
      this.setData({ activeCategory: 'all', onlyOpen: false })
    }

    const candidates = noodleService.buildCandidates(filtered)

    // 如果是通过好友约饭深链接进入，优先展示好友推荐的面馆
    if (this._incomingShareOptions) {
      const sharedShop = noodleService.decodeShareOptions(this._incomingShareOptions, this.data.userLocation)
      this._incomingShareOptions = null
      if (sharedShop) {
        const mergedList = [sharedShop].concat(filtered.filter((s) => store.shopKey(s) !== store.shopKey(sharedShop)))
        const mergedCand = [sharedShop].concat(candidates.filter((s) => store.shopKey(s) !== store.shopKey(sharedShop))).slice(0, 10)
        this.setData({ filteredList: mergedList, fromShareShop: true })
        this.selectRestaurant(sharedShop, mergedList, mergedCand)
        return
      }
    }

    const first = candidates[0] || filtered[0]
    this.setData({ filteredList: filtered })
    this.selectRestaurant(first, filtered, candidates)
  },

  // 选中并展示某家面馆（联动多店地图标记 + 真实街道步行路线）
  selectRestaurant(shop, listForMarkers, candidates) {
    if (!shop) return
    const list = listForMarkers || this.data.filteredList || this.data.allList || [shop]
    const markers = noodleService.buildMapMarkers(list, shop)

    const patch = {
      restaurant: shop,
      mapMarkers: markers,
      foodImgError: false,
      isRealRoute: false,
      loading: false,
      error: null
    }
    if (candidates) {
      patch.candidates = candidates
    }

    this.setData(patch)
    this.syncShopUserState(shop)

    setTimeout(() => {
      this.focusOnUserAndRestaurant()
    }, 150)
  },

  // 好友约饭横幅关闭 & 时段场景条点击（夜宵一键开启营业中）
  dismissShareBanner() {
    this.setData({ fromShareShop: false })
  },
  onMealBannerTap() {
    if (this.data.mealContext && this.data.mealContext.isLateNight && !this.data.onlyOpen) {
      this.toggleOnlyOpen()
      wx.showToast({ title: '已开启「仅看营业中」', icon: 'none' })
    }
  },

  // 底卡左右滑动切店手势
  onSheetTouchStart(e) {
    const touch = e.touches && e.touches[0]
    if (!touch) return
    this._touchStartX = touch.clientX
    this._touchStartY = touch.clientY
  },
  onSheetTouchEnd(e) {
    const touch = e.changedTouches && e.changedTouches[0]
    if (!touch || this._touchStartX === undefined) return
    const dx = touch.clientX - this._touchStartX
    const dy = touch.clientY - this._touchStartY
    this._touchStartX = undefined

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      this.stepRestaurant(dx < 0 ? 1 : -1)
    }
  },

  // 切换上一家(-1) / 下一家(1)
  stepRestaurant(delta) {
    const { candidates, restaurant, filteredList } = this.data
    if (!candidates || candidates.length <= 1) return
    const curKey = store.shopKey(restaurant)
    const curIdx = candidates.findIndex((c) => store.shopKey(c) === curKey)
    const nextIdx = (curIdx + delta + candidates.length) % candidates.length
    wx.vibrateShort({ type: 'light' })
    this.selectRestaurant(candidates[nextIdx], filteredList)
  },

  // 手机摇一摇触发吃面盲盒
  startShakeListener() {
    if (this._shakeListening) return
    this._shakeListening = true
    wx.startAccelerometer({ interval: 'ui', fail: () => {} })
    this._onAccel = (res) => {
      if (this.data.showGacha || !this.data.filteredList.length) return
      const force = Math.abs(res.x) + Math.abs(res.y) + Math.abs(res.z)
      const now = Date.now()
      if (force > 3.2 && now - (this._lastShakeAt || 0) > 2500) {
        this._lastShakeAt = now
        wx.vibrateShort({ type: 'medium' })
        this.openGacha()
      }
    }
    wx.onAccelerometerChange(this._onAccel)
  },

  stopShakeListener() {
    if (!this._shakeListening) return
    this._shakeListening = false
    if (this._onAccel && wx.offAccelerometerChange) {
      wx.offAccelerometerChange(this._onAccel)
    }
    wx.stopAccelerometer({ fail: () => {} })
  },

  // 不想看（避雷）
  handleBlockShop() {
    const { restaurant } = this.data
    if (!restaurant) return
    wx.showModal({
      title: '加入避雷名单',
      content: `屏蔽「${restaurant.name}」后，首页推荐、盲盒与榜单将自动跳过这家（可在“我的-避雷名单”中恢复）`,
      confirmText: '确认避雷',
      confirmColor: '#ef4444',
      success: (res) => {
        if (!res.confirm) return
        store.blockShop(restaurant)
        wx.showToast({ title: '已屏蔽，不再推荐', icon: 'none' })
        this.setData({ sheetExpanded: false })
        this.applyFilters()
      }
    })
  },

  // 点击地图上的任意面馆气泡切换
  onMarkerTap(e) {
    const markerId = e.detail && e.detail.markerId
    if (!markerId) return
    const marker = (this.data.mapMarkers || []).find((m) => m.id === markerId)
    if (!marker) return
    const list = this.data.filteredList.length ? this.data.filteredList : this.data.allList
    const shop = list.find((s) => store.shopKey(s) === marker.shopId)
    if (shop) {
      wx.vibrateShort({ type: 'light' })
      this.selectRestaurant(shop, list)
    }
  },

  // 搜索框输入与确认
  onSearchInput(e) {
    this.setData({ searchKeyword: e.detail.value })
  },
  onSearchConfirm() {
    const kw = (this.data.searchKeyword || '').trim()
    if (kw) {
      store.addSearchHistory(kw)
    }
    this.setData({ activeCategory: 'all' })
    if (this.data.userLocation) {
      this.searchNearbyRestaurants(this.data.userLocation, kw || '面馆')
    }
  },
  clearSearch() {
    this.setData({ searchKeyword: '', activeCategory: 'all' })
    if (this.data.userLocation) {
      this.searchNearbyRestaurants(this.data.userLocation, '面馆')
    }
  },

  // 快捷口味筛选
  selectCategory(e) {
    const key = e.currentTarget.dataset.key
    if (key === this.data.activeCategory) return
    this.setData({ activeCategory: key })
    this.applyFilters()
  },

  // 仅看营业中开关
  toggleOnlyOpen() {
    const next = !this.data.onlyOpen
    this.setData({ onlyOpen: next })
    this.applyFilters()
  },

  // 展开 / 收起底卡详情
  toggleSheetExpand() {
    this.setData({ sheetExpanded: !this.data.sheetExpanded })
  },

  // 换一家
  changeRestaurant() {
    this.stepRestaurant(1)
  },

  // 收藏 / 取消收藏
  toggleLike() {
    const { restaurant } = this.data
    if (!restaurant) return
    const liked = store.toggleFavorite(restaurant)
    wx.vibrateShort({ type: 'light' })
    this.syncShopUserState(restaurant)
    wx.showToast({
      title: liked ? '已加入收藏' : '已取消收藏',
      icon: liked ? 'success' : 'none',
      duration: 1000
    })
  },

  // 吃面打卡
  handleCheckin() {
    const { restaurant, checkedToday } = this.data
    if (!restaurant) return
    if (checkedToday) {
      wx.showToast({ title: '今天已经打过卡啦 🍜', icon: 'none' })
      return
    }
    store.addCheckin(restaurant)
    wx.vibrateShort({ type: 'medium' })
    this.syncShopUserState(restaurant)
    wx.showToast({ title: '打卡成功！嗦面愉快 🍜', icon: 'success', duration: 1300 })
  },

  // 复制地址
  copyAddress() {
    const addr = this.data.restaurant && this.data.restaurant.address
    if (!addr) return
    wx.setClipboardData({
      data: `${this.data.restaurant.name} ${addr}`,
      success: () => {
        wx.showToast({ title: '地址已复制', icon: 'success', duration: 1000 })
      }
    })
  },

  // 拨打电话
  callShop() {
    const { restaurant } = this.data
    if (!restaurant || !restaurant.tel) return
    const phoneNumber = String(restaurant.tel).split(/[;,，；]/)[0].trim()
    wx.makePhoneCall({ phoneNumber, fail: () => {} })
  },

  // 预览门店图（支持多图左右滑动）
  previewPhoto() {
    const shop = this.data.restaurant
    if (!shop) return
    if (shop.photos && shop.photos.length > 0) {
      wx.previewImage({ urls: shop.photos, current: shop.photos[0] })
    } else if (shop.foodImage && shop.foodImage.indexOf('http') === 0) {
      wx.previewImage({ urls: [shop.foodImage], current: shop.foodImage })
    } else {
      wx.showToast({ title: '暂无实景图', icon: 'none' })
    }
  },

  previewGalleryPhoto(e) {
    const url = e.currentTarget.dataset.url
    const photos = (this.data.restaurant && this.data.restaurant.photos) || []
    if (url && photos.length) {
      wx.previewImage({ urls: photos, current: url })
    }
  },

  onFoodImgError() {
    this.setData({ foodImgError: true })
  },

  // 打开导航
  openNavigation() {
    const { restaurant } = this.data
    if (!restaurant || !restaurant.location) {
      wx.showToast({ title: '导航信息不完整', icon: 'none' })
      return
    }
    wx.openLocation({
      latitude: restaurant.location.lat,
      longitude: restaurant.location.lng,
      name: restaurant.name,
      address: restaurant.address,
      scale: 18
    })
  },

  // 页面跳转
  goRank() {
    wx.navigateTo({ url: '/pages/rank/rank' })
  },
  goProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' })
  },

  // ============ 吃面盲盒抽签 ============
  openGacha() {
    const list = this.data.filteredList
    if (!list || list.length === 0) {
      wx.showToast({ title: '附近暂无可抽选的面馆', icon: 'none' })
      return
    }
    this.setData({ showGacha: true, gachaResult: null, gachaSpinning: false })
    this.spinGacha()
  },

  closeGacha() {
    if (this._gachaTimer) {
      clearInterval(this._gachaTimer)
      this._gachaTimer = null
    }
    this.setData({ showGacha: false, gachaSpinning: false })
  },

  spinGacha() {
    const list = this.data.filteredList
    if (!list || list.length === 0 || this.data.gachaSpinning) return

    this.setData({ gachaSpinning: true })
    let ticks = 0
    const maxTicks = 12
    this._gachaTimer = setInterval(() => {
      const rand = list[Math.floor(Math.random() * list.length)]
      this.setData({ gachaResult: rand })
      ticks += 1
      if (ticks >= maxTicks) {
        clearInterval(this._gachaTimer)
        this._gachaTimer = null
        wx.vibrateShort({ type: 'medium' })
        this.setData({ gachaSpinning: false })
      }
    }, 90)
  },

  confirmGacha() {
    const picked = this.data.gachaResult
    this.closeGacha()
    if (picked) {
      this.selectRestaurant(picked, this.data.filteredList)
    }
  },

  // ============ 地图聚焦与步行连线 ============
  onMapTap() {
    if (this.data.sheetExpanded) {
      this.setData({ sheetExpanded: false })
    }
  },
  onMapRegionChange() {},
  onMapScaleChange() {},

  moveToUserLocation() {
    this.focusOnUserAndRestaurant()
  },

  focusOnUserAndRestaurant() {
    const { userLocation, restaurant } = this.data
    if (!userLocation || !restaurant || !restaurant.location) return

    const targetKey = store.shopKey(restaurant)

    // 先画一条轻量直线引导线，确保瞬时反馈
    const fallbackPolyline = [
      {
        points: [
          { latitude: userLocation.latitude, longitude: userLocation.longitude },
          { latitude: restaurant.location.lat, longitude: restaurant.location.lng }
        ],
        color: '#FF642EDD',
        width: 5,
        dottedLine: true,
        arrowLine: true,
        borderColor: '#FFFFFFAA',
        borderWidth: 1
      }
    ]

    const centerLng = (userLocation.longitude + restaurant.location.lng) / 2
    const centerLat = (userLocation.latitude + restaurant.location.lat) / 2

    this.setData({
      mapLongitude: centerLng,
      mapLatitude: centerLat,
      polyline: fallbackPolyline
    })

    if (!this.mapContext) {
      this.mapContext = wx.createMapContext('restaurantMap', this)
    }
    if (this.mapContext) {
      this.mapContext.includePoints({
        points: [
          { longitude: userLocation.longitude, latitude: userLocation.latitude },
          { longitude: restaurant.location.lng, latitude: restaurant.location.lat }
        ],
        padding: [190, 80, 390, 80],
        fail: () => {}
      })
    }

    // 异步请求高德真实街道步行路径规划，拿到后升级为真实街道实线与精准耗时
    noodleService.getWalkingRoute(userLocation, restaurant.location).then((route) => {
      if (!route || !route.points || route.points.length < 2) return
      if (!this.data.restaurant || store.shopKey(this.data.restaurant) !== targetKey) return

      const updatedShop = Object.assign({}, this.data.restaurant, {
        walkingTime: route.durationMin,
        distanceText: route.distanceText
      })
      const realPolyline = [
        {
          points: route.points,
          color: '#FF642EE6',
          width: 6,
          dottedLine: false,
          arrowLine: true,
          borderColor: '#FFFFFFCC',
          borderWidth: 1
        }
      ]
      this.setData({
        restaurant: updatedShop,
        polyline: realPolyline,
        isRealRoute: true
      })
    })
  },

  retryLoad() {
    if (this.data.userLocation) {
      this.searchNearbyRestaurants(this.data.userLocation)
    } else {
      this.getUserLocation()
    }
  }
})
