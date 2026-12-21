import { ORDER_STATUS } from "./constants.js";

// Which status a store manager can move an order to, from each current status
export const MANAGER_NEXT = {
  [ORDER_STATUS.PENDING]: [ORDER_STATUS.CONFIRMED, ORDER_STATUS.CANCELLED],
  [ORDER_STATUS.CONFIRMED]: [ORDER_STATUS.READY, ORDER_STATUS.CANCELLED],
  [ORDER_STATUS.READY]: [ORDER_STATUS.OUT, ORDER_STATUS.CANCELLED],
  [ORDER_STATUS.OUT]: [ORDER_STATUS.DELIVERED, ORDER_STATUS.CANCELLED],
  [ORDER_STATUS.DELIVERED]: [],
  [ORDER_STATUS.CANCELLED]: [],
};

// All statuses from which an order is allowed to move to the target status
export function statusesBefore(target) {
  return Object.entries(MANAGER_NEXT)
    .filter(([, next]) => next.includes(target))
    .map(([from]) => from);
}