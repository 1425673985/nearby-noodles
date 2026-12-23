// pages/profile/profile.js · V2.0 寻面足迹与偏好中心
const store = require('../../utils/store.js')
const noodleService = require('../../utils/noodle-service.js')

function formatCheckinTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const m = d.getMonth() + 1
  const day = d.getDate()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${m}月${day}日 ${hh}:${mm}`
}

Page({
  data: {
    activeTab: 'favorites',
    favorites: [],
    checkins: [],
    blocked: [],
    stats: {
      favoriteCount: 0,
      checkinCount: 0,
      uniqueShopCount: 0,
      topCategory: '暂无'
    },
    prefs: {
      radius: 3000,
      onlyOpen: false
    },
    radiusOptions: [
      { label: '1km', value: 1000 },
      { label: '3km', value: 3000 },
      { label: '5km', value: 5000 }
    ],
    providerName: '',
    versionDisplay: 'v2.0.2'
  },

  onLoad() {
    this.getVersionInfo()
    this.setData({
      providerName: noodleService.getProviderName()
    })
  },

  onShow() {
    this.refreshData()
  },

  refreshData() {
    const favorites = store.getFavoritesList()
    const checkins = store.getCheckins().map((item) =>
      Object.assign({}, item, {
        timeText: formatCheckinTime(item.checkedAt)
      })
    )
    const blocked = store.getBlockedList()
    const stats = store.getStats()
    const prefs = store.getPrefs()

    this.setData({
      favorites,
      checkins,
      blocked,
      stats,
      prefs
    })
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab !== this.data.activeTab) {
      this.setData({ activeTab: tab })
    }
  },

  // 点击收藏/打卡店铺：回首页地图定位展示
  openFavoriteOnMap(e) {
    const item = this.data.favorites[e.currentTarget.dataset.index]
    this.jumpToShop(item, '我的收藏')
  },
  openCheckinOnMap(e) {
    const item = this.data.checkins[e.currentTarget.dataset.index]
    this.jumpToShop(item, '曾经打卡')
  },
  jumpToShop(shop, highlightText) {
    if (!shop) return
    const app = getApp()
    app.globalData.pendingShop = Object.assign({}, shop, {
      highlight: 'score',
      highlightText
    })
    wx.navigateBack({
      fail: () => wx.reLaunch({ url: '/pages/index/index' })
    })
  },

  // 一键导航
  navigateFavorite(e) {
    this.openNav(this.data.favorites[e.currentTarget.dataset.index])
  },
  navigateCheckin(e) {
    this.openNav(this.data.checkins[e.currentTarget.dataset.index])
  },
  openNav(shop) {
    if (!shop || !shop.location) {
      wx.showToast({ title: '位置信息缺失', icon: 'none' })
      return
    }
    wx.openLocation({
      latitude: shop.location.lat,
      longitude: shop.location.lng,
      name: shop.name,
      address: shop.address,
      scale: 18
    })
  },

  // 移除收藏
  removeFavorite(e) {
    const item = this.data.favorites[e.currentTarget.dataset.index]
    if (!item) return
    store.removeFavoriteByKey(store.shopKey(item))
    wx.showToast({ title: '已移除收藏', icon: 'none' })
    this.refreshData()
  },

  // 从避雷名单恢复推荐
  restoreBlocked(e) {
    const item = this.data.blocked[e.currentTarget.dataset.index]
    if (!item) return
    store.unblockShop(store.shopKey(item))
    getApp().globalData.needRefresh = true
    wx.showToast({ title: '已恢复推荐', icon: 'success', duration: 1000 })
    this.refreshData()
  },

  // 清空打卡记录
  confirmClearCheckins() {
    wx.showModal({
      title: '清空打卡足迹',
      content: '确定要清空所有历史打卡记录吗？',
      confirmColor: '#ef4444',
      success: (res) => {
        if (res.confirm) {
          store.clearCheckins()
          this.refreshData()
          wx.showToast({ title: '已清空', icon: 'none' })
        }
      }
    })
  },

  // 修改默认搜索半径
  selectRadius(e) {
    const radius = Number(e.currentTarget.dataset.val)
    if (radius === this.data.prefs.radius) return
    const next = store.updatePrefs({ radius })
    getApp().globalData.needRefresh = true
    this.setData({ prefs: next })
    wx.showToast({ title: `已设为附近 ${radius / 1000}km`, icon: 'success', duration: 1000 })
  },

  // 修改默认仅看营业中
  toggleDefaultOnlyOpen(e) {
    const onlyOpen = !!e.detail.value
    const next = store.updatePrefs({ onlyOpen })
    getApp().globalData.needRefresh = true
    this.setData({ prefs: next })
  },

  getVersionInfo() {
    try {
      const accountInfo = wx.getAccountInfoSync()
      const miniProgram = accountInfo.miniProgram || {}
      const envMap = { release: '正式版', trial: '体验版', develop: '开发版' }
      const envText = envMap[miniProgram.envVersion] || ''
      const ver = miniProgram.version || '2.0.2'
      this.setData({
        versionDisplay: envText ? `v${ver} (${envText})` : `v${ver}`
      })
    } catch (e) {
      this.setData({ versionDisplay: 'v2.0.2' })
    }
  }
})
