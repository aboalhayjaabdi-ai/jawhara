import type { AdminLocale } from "./auth";

/**
 * Scoped to exactly what the restricted "fulfillment_staff" role sees: the Orders and Products
 * sections' own simplified read/fulfillment-only views (see the role-aware branches in
 * app/admin/(authenticated)/orders/page.tsx, orders/[id]/page.tsx, products/page.tsx,
 * products/[id]/page.tsx) plus the shared admin shell (sidebar/topbar/sign-out). The rest of the
 * admin (customers, discounts, settings, etc.) is unreachable for this role -- see
 * lib/admin/permissions.ts -- and stays Swedish-only; nothing there needs an entry here.
 *
 * Deliberately never translates real business data (product titles, customer names/addresses,
 * order notes, SKUs) -- only this file's own fixed interface strings.
 */
const DICTIONARY = {
  "nav.orders": { sv: "Ordrar", zh: "订单" },
  "nav.products": { sv: "Produkter", zh: "产品" },
  "nav.signOut": { sv: "Logga ut", zh: "退出登录" },
  "nav.openMenu": { sv: "Öppna meny", zh: "打开菜单" },

  "orders.title": { sv: "Ordrar", zh: "订单" },
  "orders.searchPlaceholder": { sv: "Sök ordernummer eller e-post…", zh: "搜索订单号或电子邮件…" },
  "orders.filter.all": { sv: "Alla", zh: "全部" },
  "orders.filter.unfulfilled": { sv: "Ej fulfilled", zh: "待处理" },
  "orders.filter.partiallyFulfilled": { sv: "Delvis fulfilled", zh: "部分处理" },
  "orders.filter.fulfilled": { sv: "Fulfilled", zh: "已处理" },
  "orders.col.order": { sv: "Order", zh: "订单" },
  "orders.col.date": { sv: "Datum", zh: "日期" },
  "orders.col.customer": { sv: "Kund", zh: "客户" },
  "orders.col.items": { sv: "Antal artiklar", zh: "商品数量" },
  "orders.col.status": { sv: "Fulfillment", zh: "处理状态" },
  "orders.empty": { sv: "Inga ordrar hittades.", zh: "未找到订单。" },
  "orders.bulkFulfill": { sv: "Markera som fulfilled", zh: "标记为已处理" },
  "orders.selected": { sv: "valda", zh: "已选择" },
  "orders.status.FULFILLED": { sv: "Fulfilled", zh: "已处理" },
  "orders.status.PARTIALLY_FULFILLED": { sv: "Delvis fulfilled", zh: "部分处理" },
  "orders.status.UNFULFILLED": { sv: "Ej fulfilled", zh: "待处理" },
  "orders.searchAny": { sv: "Sök order, namn, telefon, spårningsnummer…", zh: "搜索订单号、姓名、电话、运单号…" },
  "orders.count": { sv: "ordrar", zh: "个订单" },
  "orders.fulfilledToast": { sv: "order(er) markerade som fulfilled", zh: "个订单已标记为已处理" },
  "orders.skipped": { sv: "hoppades över", zh: "已跳过" },
  "orders.items": { sv: "artiklar", zh: "件商品" },
  "orders.filters": { sv: "Filter", zh: "筛选" },
  "orders.filter.fulfillment": { sv: "Fulfillment", zh: "处理状态" },
  "orders.filter.exactDate": { sv: "Exakt datum", zh: "具体日期" },
  "orders.filter.from": { sv: "Från", zh: "从" },
  "orders.filter.to": { sv: "Till", zh: "到" },
  "orders.filter.sort": { sv: "Sortering", zh: "排序" },
  "orders.filter.newest": { sv: "Senaste först", zh: "最新优先" },
  "orders.filter.oldest": { sv: "Äldsta först", zh: "最早优先" },
  "orders.filter.date": { sv: "Datum", zh: "日期" },
  "orders.filter.datePlaceholder": { sv: "åååå-mm-dd", zh: "年-月-日" },
  "orders.filter.remove": { sv: "Ta bort filter", zh: "移除筛选" },
  "orders.filter.clearAll": { sv: "Rensa alla", zh: "全部清除" },

  "order.back": { sv: "← Ordrar", zh: "← 返回订单" },
  "order.items": { sv: "Artiklar", zh: "商品" },
  "order.noItems": { sv: "Inga artiklar hittades.", zh: "未找到商品。" },
  "order.qty": { sv: "Antal", zh: "数量" },
  "order.sku": { sv: "SKU", zh: "货号" },
  "order.productDeleted": { sv: "Produkten har tagits bort", zh: "该商品已删除" },
  "order.noImage": { sv: "Ingen bild", zh: "无图片" },
  "order.shippingAddress": { sv: "Leveransadress", zh: "收货地址" },
  "order.phone": { sv: "Telefon", zh: "电话" },
  "order.customer": { sv: "Kund", zh: "客户" },
  "order.guest": { sv: "Gäst", zh: "访客" },
  "order.fulfillmentStatus": { sv: "Fulfillment", zh: "处理状态" },
  "order.shipments": { sv: "Leveranser", zh: "已发货包裹" },
  "order.carrier": { sv: "Transportör", zh: "承运商" },
  "order.trackingNumber": { sv: "Spårningsnummer", zh: "追踪号" },
  "order.chinaTracking": { sv: "Spårningsnummer (Kina)", zh: "国内快递单号" },
  "order.alreadyCancelled": { sv: "Den här ordern är avbruten.", zh: "此订单已取消。" },

  "fulfillment.title": { sv: "Fulfill artiklar", zh: "创建发货单" },
  "fulfillment.remaining": { sv: "av", zh: "/" },
  "fulfillment.trackingNumber": { sv: "Spårningsnummer", zh: "追踪号" },
  "fulfillment.notify": { sv: "Meddela kund via e-post", zh: "通过电子邮件通知客户" },
  "fulfillment.notifyHint": {
    sv: "Kunden får automatiskt ett mejl med spårningsnumret när du sparar. Utan spårningsnummer skickas mejlet när numret läggs till.",
    zh: "保存后，客户会自动收到包含追踪号的电子邮件。若暂未填写追踪号，则在添加追踪号时发送邮件。",
  },
  "fulfillment.done": { sv: "Artiklarna är fulfilled", zh: "发货单已创建" },
  "order.print": { sv: "Skriv ut", zh: "打印" },
  "order.prev": { sv: "Föregående order", zh: "上一个订单" },
  "order.next": { sv: "Nästa order", zh: "下一个订单" },
  "order.copy": { sv: "Kopiera", zh: "复制" },
  "order.copied": { sv: "Kopierat", zh: "已复制" },
  "fulfillment.submit": { sv: "Fulfill", zh: "标记为已发货" },
  "fulfillment.submitting": { sv: "Sparar…", zh: "创建发货中…" },
  "tracking.add": { sv: "Lägg till spårning", zh: "添加追踪号" },
  "tracking.edit": { sv: "Redigera spårning", zh: "修改追踪号" },
  "tracking.save": { sv: "Spara", zh: "保存" },
  "tracking.saving": { sv: "Sparar...", zh: "保存中…" },
  "tracking.close": { sv: "Avbryt", zh: "取消" },
  "tracking.saved": { sv: "Spårningen är sparad", zh: "追踪号已保存" },
  "tracking.notifyHint": {
    sv: "Kunden får leveransmejlet med numret när du sparar.",
    zh: "保存后，系统会自动向客户发送包含此追踪号的发货邮件。",
  },
  "fulfillment.selectAtLeastOne": { sv: "Välj minst en artikel.", zh: "请至少选择一件商品。" },

  "products.title": { sv: "Produkter", zh: "产品" },
  "products.searchPlaceholder": { sv: "Sök titel eller SKU…", zh: "搜索标题或货号…" },
  "products.col.image": { sv: "Bild", zh: "图片" },
  "products.col.title": { sv: "Titel", zh: "标题" },
  "products.col.status": { sv: "Status", zh: "状态" },
  "products.col.price": { sv: "Pris", zh: "价格" },
  "products.empty": { sv: "Inga produkter hittades.", zh: "未找到产品。" },
  "products.status.active": { sv: "Aktiv", zh: "上架中" },
  "products.status.draft": { sv: "Utkast", zh: "草稿" },
  "products.status.archived": { sv: "Arkiverad", zh: "已归档" },

  "product.back": { sv: "← Produkter", zh: "← 返回产品" },
  "product.images": { sv: "Bilder", zh: "图片" },
  "product.noImages": { sv: "Inga bilder", zh: "暂无图片" },
  "product.description": { sv: "Beskrivning", zh: "描述" },
  "product.variants": { sv: "Varianter", zh: "款式/规格" },
  "product.col.option": { sv: "Alternativ", zh: "选项" },
  "product.col.sku": { sv: "SKU", zh: "货号" },
  "product.col.price": { sv: "Pris", zh: "价格" },
  "product.col.stock": { sv: "Lager", zh: "库存" },
  "product.stock.inStock": { sv: "I lager", zh: "有库存" },
  "product.stock.outOfStock": { sv: "Slut i lager", zh: "缺货" },
  "product.stock.untracked": { sv: "Spåras inte", zh: "不追踪库存" },
  "product.notFound": { sv: "Produkten hittades inte.", zh: "未找到该产品。" },

  "common.search": { sv: "Sök", zh: "搜索" },
  "common.select": { sv: "Välj", zh: "选择" },
  "common.done": { sv: "Klar", zh: "完成" },
  "common.clearSelection": { sv: "Avmarkera", zh: "取消选择" },
  "common.selectAll": { sv: "Markera alla", zh: "全选" },
  "common.clearSearch": { sv: "Rensa sökning", zh: "清除搜索" },
  "common.prev": { sv: "Föregående sida", zh: "上一页" },
  "common.next": { sv: "Nästa sida", zh: "下一页" },
  "common.viewOnlyNotice": {
    sv: "Visningsläge: du kan se produktinformation men inte redigera den.",
    zh: "只读模式：您可以查看产品信息，但无法编辑。",
  },
} as const;

export type I18nKey = keyof typeof DICTIONARY;

export function t(locale: AdminLocale, key: I18nKey): string {
  return DICTIONARY[key][locale] ?? DICTIONARY[key].sv;
}
