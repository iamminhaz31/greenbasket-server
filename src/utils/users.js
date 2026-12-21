import { ObjectId } from "mongodb";

// Finds a user by id, whichever way the id is stored in the database
export function userFilter(userId) {
  const conditions = [{ id: userId }, { _id: userId }];
  if (ObjectId.isValid(userId)) {
    conditions.push({ _id: new ObjectId(userId) });
  }
  return { $or: conditions };
}