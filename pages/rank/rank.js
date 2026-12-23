// pages/rank/rank.js · V2.0 四大榜单（综合 / 距离 / 好评 / 性价比）
const noodleService = require('../../utils/noodle-service.js')
const store = require('../../utils/store.js')

const TABS = [
  { key: 'score', label: '综合榜', desc: '综合距离、评分与营业状态智能排序' },
  { key: 'distance', label: '距离榜', desc: '按离你由近到远排序' },
  { key: 'rating', label: '好评榜', desc: '按高德口碑评分由高到低排序' },
  { key: 'value', label: '性价比', desc: '高评分且人均亲民的面馆优先' }
]

Page({
  data: {
    tabs: TABS,
    activeTab: 'score',
    tabDesc: TABS[0].desc,
    categories: noodleService.QUICK_CATEGORIES,
    activeCategory: 'all',
    onlyOpen: false,
    list: [],
    imgErr: {},
    likedMap: {},
    emptyTitle: '还没有附近面馆数据',
    emptyDesc: '先回首页定位并搜索一次面馆',
    emptyBtnText: '回首页找面馆'
  },

  onShow() {
    this.syncLikedMap()
    this.renderRank()
  },

  syncLikedMap() {
    const map = store.getFavoritesMap()
    const likedMap = {}
    Object.keys(map).forEach((k) => {
      likedMap[k] = true
    })
    this.setData({ likedMap })
  },

  getNearby() {
    const app = getApp()
    return ((app.globalData && app.globalData.nearbyList) || []).slice()
  },

  switchTab(e) {
    const key = e.currentTarget.dataset.key
    if (key === this.data.activeTab) return
    const tab = TABS.find((t) => t.key === key) || TABS[0]
    this.setData({ activeTab: key, tabDesc: tab.desc })
    this.renderRank()
  },

  selectCategory(e) {
    const key = e.currentTarget.dataset.key
    if (key === this.data.activeCategory) return
    this.setData({ activeCategory: key })
    this.renderRank()
  },

  toggleOnlyOpen() {
    this.setData({ onlyOpen: !this.data.onlyOpen })
    this.renderRank()
  },

  renderRank() {
    const all = this.getNearby()
    const { activeTab, activeCategory, onlyOpen } = this.data

    if (!all.length) {
      this.setData({
        list: [],
        emptyTitle: '还没有附近面馆数据',
        emptyDesc: '先回首页定位并搜索一次面馆吧',
        emptyBtnText: '回首页找面馆'
      })
      return
    }

    let filtered = all.filter((s) => !store.isBlocked(s))
    if (activeCategory !== 'all') {
      filtered = filtered.filter(
        (s) =>
          s.filterKey === activeCategory ||
          (s.category && s.category.indexOf(activeCategory) !== -1) ||
          (s.name && s.name.indexOf(activeCategory) !== -1)
      )
    }
    if (onlyOpen) {
      filtered = filtered.filter((s) => !s.openClosed)
    }

    if (activeTab === 'score') {
      filtered.sort((a, b) => (b.score || 0) - (a.score || 0) || a.distance - b.distance)
    } else if (activeTab === 'distance') {
      filtered.sort((a, b) => a.distance - b.distance)
    } else if (activeTab === 'rating') {
      const rated = filtered.filter((s) => s.ratingNum > 0)
      if (!rated.length) {
        this.setData({
          list: [],
          emptyTitle: '暂无评分数据',
          emptyDesc: '当前筛选下没有带评分的面馆，试试切换其他榜单或品类',
          emptyBtnText: '看综合榜'
        })
        return
      }
      filtered = rated.sort((a, b) => b.ratingNum - a.ratingNum || a.distance - b.distance)
    } else if (activeTab === 'value') {
      const withCost = filtered.filter((s) => s.costNum > 0)
      if (!withCost.length) {
        this.setData({
          list: [],
          emptyTitle: '暂无人均消费数据',
          emptyDesc: '当前筛选下暂无标注人均的面馆，试试看综合榜或距离榜',
          emptyBtnText: '看综合榜'
        })
        return
      }
      // 性价比分 = 评分权重 - 人均成本权重
      filtered = withCost.sort((a, b) => {
        const va = (a.ratingNum || 3.8) * 18 - a.costNum
        const vb = (b.ratingNum || 3.8) * 18 - b.costNum
        return vb - va || a.distance - b.distance
      })
    }

    if (!filtered.length) {
      this.setData({
        list: [],
        emptyTitle: '当前筛选下没有面馆',
        emptyDesc: '可以放宽品类或取消「仅营业中」试试',
        emptyBtnText: '重置筛选'
      })
      return
    }

    this.setData({
      list: filtered.slice(0, 20),
      imgErr: {}
    })
  },

  handleEmptyAction() {
    if (!this.getNearby().length) {
      this.backHome()
      return
    }
    this.setData({
      activeTab: 'score',
      tabDesc: TABS[0].desc,
      activeCategory: 'all',
      onlyOpen: false
    })
    this.renderRank()
  },

  onImgErr(e) {
    const i = e.currentTarget.dataset.index
    this.setData({ ['imgErr.' + i]: true })
  },

  previewItemPhoto(e) {
    const item = this.data.list[e.currentTarget.dataset.index]
    if (!item) return
    if (item.photos && item.photos.length) {
      wx.previewImage({ urls: item.photos, current: item.photos[0] })
    } else if (item.foodImage && item.foodImage.indexOf('http') === 0) {
      wx.previewImage({ urls: [item.foodImage], current: item.foodImage })
    } else {
      wx.showToast({ title: '暂无实景图', icon: 'none' })
    }
  },

  toggleItemLike(e) {
    const item = this.data.list[e.currentTarget.dataset.index]
    if (!item) return
    const liked = store.toggleFavorite(item)
    wx.vibrateShort({ type: 'light' })
    this.syncLikedMap()
    wx.showToast({ title: liked ? '已收藏' : '已取消', icon: 'none', duration: 900 })
  },

  navigateItem(e) {
    const item = this.data.list[e.currentTarget.dataset.index]
    if (!item || !item.location) return
    wx.openLocation({
      latitude: item.location.lat,
      longitude: item.location.lng,
      name: item.name,
      address: item.address,
      scale: 18
    })
  },

  selectItem(e) {
    const item = this.data.list[e.currentTarget.dataset.index]
    if (!item) return
    const app = getApp()
    const mapHighlight = {
      score: { highlight: 'score', highlightText: '综合推荐' },
      rating: { highlight: 'rating', highlightText: '高分优选' },
      value: { highlight: 'score', highlightText: '高性价比' },
      distance: { highlight: 'distance', highlightText: '离你最近' }
    }
    const hl = mapHighlight[this.data.activeTab] || mapHighlight.distance
    app.globalData.pendingShop = Object.assign({}, item, hl)
    wx.navigateBack({
      fail: () => wx.reLaunch({ url: '/pages/index/index' })
    })
  },

  backHome() {
    wx.navigateBack({
      fail: () => wx.reLaunch({ url: '/pages/index/index' })
    })
  }
})
