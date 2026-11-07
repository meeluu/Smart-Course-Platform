/**
 * 云端工作台的未提交表单草稿
 * ----------------------------------------------------------------------------
 * 必须放在模块作用域：`<script setup>` 的顶层变量属于组件实例，
 * 页面切换（组件重建）后就会丢失。这里只存内存，不写 localStorage：
 * 草稿是本次会话的临时状态，刷新后按「未提交」处理。
 */
export const cloudDrafts = new Map<string, unknown>()

/** 清空草稿：退出登录、切换账号或测试之间重置 */
export function clearCloudDrafts(): void {
  cloudDrafts.clear()
}
