import { getOrderProfit } from "@/lib/profit/report";
import { OrderProfitCard } from "./order-profit-card";

/** Server part of the order page's profit card (streamed in, so the order itself shows at once). */
export async function OrderProfitSection({ orderId }: { orderId: string }) {
  try {
    const p = await getOrderProfit(orderId);
    if (!p) return null;
    return <OrderProfitCard orderId={orderId} p={p} />;
  } catch (err) {
    console.error("order profit failed", err);
    return <section className="adm-card px-4 py-3.5 text-[13px] text-gray-500 md:px-5">Vinsten kunde inte beräknas just nu.</section>;
  }
}
