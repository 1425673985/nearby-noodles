// app.js · V2.0
const store = require('./utils/store.js')

App({
  onLaunch() {
    const logs = wx.getStorageSync('logs') || []
    logs.unshift(Date.now())
    wx.setStorageSync('logs', logs.slice(0, 30))

    // 初始化用户偏好
    this.globalData.prefs = store.getPrefs()

    wx.login({
      success: (res) => {
        console.log('V2.0 登录成功', res.code)
      }
    })
  },
  globalData: {
    version: '2.0.2',
    userInfo: null,
    location: null,
    userLocation: null,     // 当前搜索中心（本人定位或手动选点）
    locationLabel: '当前位置',
    nearbyList: [],         // 附近面馆完整列表
    pendingShop: null,      // 从排行页/足迹页选中待首页展示的面馆
    needRefresh: false,     // 偏好更改后通知首页刷新
    prefs: null
  }
})
