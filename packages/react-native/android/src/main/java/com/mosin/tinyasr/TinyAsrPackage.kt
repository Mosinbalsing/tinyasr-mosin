package com.mosin.tinyasr

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class TinyAsrPackage : BaseReactPackage() {
  override fun getModule(name: String, ctx: ReactApplicationContext): NativeModule? =
    if (name == TinyAsrModule.NAME) TinyAsrModule(ctx) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(TinyAsrModule.NAME to ReactModuleInfo(TinyAsrModule.NAME, TinyAsrModule.NAME, false, false, false, true))
  }
}
