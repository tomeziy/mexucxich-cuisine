import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Edit2, X, XCircle, ArrowRight } from 'lucide-react';
import {
  isLocalTetPreorderMutation,
  subscribeToTetPreordersRealtime,
} from '../../services/tetSupabase';
import {
  classifyTetRealtimeEvent,
  playTingTingSound,
  TetRealtimeAlertKind,
  unlockNotificationAudio,
} from '../../utils/tetNotificationSound';
import { formatVND } from '../../utils/format';

interface RealtimePopupItem {
  uid: string;
  kind: TetRealtimeAlertKind;
  orderId: string;
  customerName: string;
  customerPhone: string;
  deliveryDateLunar: string;
  subtotal: number;
  itemCount: number;
  createdAt: number;
}

const ALERT_TTL_MS = 25000;

export const TetRealtimeNotifier: React.FC = () => {
  const navigate = useNavigate();
  const [alerts, setAlerts] = useState<RealtimePopupItem[]>([]);

  useEffect(() => {
    const uninstallAudio = unlockNotificationAudio();

    const unsub = subscribeToTetPreordersRealtime(payload => {
      if (!payload) return;
      const row = payload.newRow || payload.oldRow;
      const orderId = String(row?.id || '');
      const isSelfEdit = orderId ? isLocalTetPreorderMutation(orderId) : false;
      const kind = classifyTetRealtimeEvent(
        payload.eventType,
        payload.newRow,
        payload.oldRow,
        isSelfEdit
      );
      if (!kind || !orderId) return;

      playTingTingSound(kind);

      const item: RealtimePopupItem = {
        uid: `${orderId}_${kind}_${Date.now()}`,
        kind,
        orderId,
        customerName: String(row?.customer_name || 'Khách đặt Tết'),
        customerPhone: String(row?.customer_phone || ''),
        deliveryDateLunar: String(row?.delivery_date_lunar || ''),
        subtotal: Number(row?.subtotal) || 0,
        itemCount: Array.isArray(row?.items) ? row.items.length : 0,
        createdAt: Date.now(),
      };

      setAlerts(prev => [item, ...prev.filter(a => a.orderId !== orderId || a.kind !== kind)].slice(0, 4));

      // Native OS desktop notification when tab is in background and user granted permission
      if (
        typeof document !== 'undefined' &&
        document.hidden &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        const title =
          kind === 'new'
            ? `Đơn Tết mới #${orderId}!`
            : kind === 'updated'
            ? `Khách vừa sửa đơn #${orderId}!`
            : `Khách vừa hủy đơn #${orderId}`;
        try {
          const notif = new Notification(title, {
            body: `${item.customerName} (${item.customerPhone}) • ${formatVND(item.subtotal)} • ${item.deliveryDateLunar}`,
            tag: `tet-${orderId}-${kind}`,
          });
          notif.onclick = () => {
            window.focus();
            navigate('/tet');
            notif.close();
          };
        } catch {
          // ignore desktop notification failure
        }
      }
    }, 'global-notifier');

    return () => {
      unsub();
      uninstallAudio();
    };
  }, [navigate]);

  useEffect(() => {
    if (alerts.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setAlerts(prev => prev.filter(a => now - a.createdAt < ALERT_TTL_MS));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [alerts.length]);

  if (alerts.length === 0) return null;

  return (
    <div
      className="fixed top-3 left-3 right-3 sm:left-auto sm:right-4 sm:w-96 z-50 space-y-2 pointer-events-none"
      aria-live="assertive"
    >
      {alerts.map(alert => {
        const theme =
          alert.kind === 'new'
            ? {
                border: 'border-emerald-400',
                headerBg: 'bg-gradient-to-r from-red-700 to-amber-600 text-white',
                title: `CÓ ĐƠN TẾT MỚI #${alert.orderId}!`,
                icon: <Bell className="w-4 h-4 animate-bounce shrink-0" />,
              }
            : alert.kind === 'updated'
            ? {
                border: 'border-amber-400',
                headerBg: 'bg-amber-500 text-white',
                title: `KHÁCH VỪA SỬA ĐƠN #${alert.orderId}!`,
                icon: <Edit2 className="w-4 h-4 shrink-0" />,
              }
            : {
                border: 'border-rose-400',
                headerBg: 'bg-rose-600 text-white',
                title: `KHÁCH VỪA HỦY ĐƠN #${alert.orderId}`,
                icon: <XCircle className="w-4 h-4 shrink-0" />,
              };

        return (
          <div
            key={alert.uid}
            className={`pointer-events-auto bg-white rounded-2xl border-2 ${theme.border} shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200`}
          >
            <div className={`px-3.5 py-2 flex items-center justify-between gap-2 ${theme.headerBg}`}>
              <div className="flex items-center gap-1.5 font-black text-xs sm:text-sm">
                {theme.icon}
                <span>{theme.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setAlerts(prev => prev.filter(a => a.uid !== alert.uid))}
                className="p-0.5 rounded hover:bg-white/20"
                aria-label="Đóng thông báo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 text-xs space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-extrabold text-slate-900 truncate">
                    {alert.customerName}
                  </p>
                  <p className="text-slate-600 font-mono">
                    {alert.customerPhone}
                    {alert.deliveryDateLunar ? ` • ${alert.deliveryDateLunar}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-black text-sm text-red-700">{formatVND(alert.subtotal)}</p>
                  {alert.itemCount > 0 && (
                    <p className="text-[10px] text-slate-500">{alert.itemCount} món</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAlerts(prev => prev.filter(a => a.uid !== alert.uid));
                    navigate('/tet');
                  }}
                  className="flex-1 py-1.5 px-3 rounded-xl bg-red-700 hover:bg-red-800 text-white font-extrabold flex items-center justify-center gap-1 transition"
                >
                  <span>Xem đơn ngay</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAlerts(prev => prev.filter(a => a.uid !== alert.uid))}
                  className="py-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
