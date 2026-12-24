import mongoose, { Schema, model } from "mongoose";
import { cities, diets, statuses, vegTypes, allergens } from "@twiggy/shared";
mongoose.set("transactionAsyncLocalStorage", true);
const text = { type: String, required: true } as const;
const number = { type: Number, required: true } as const;
const uint = { ...number, min: 0, validate: Number.isSafeInteger };
const flag = { type: Boolean, required: true } as const;
const rating = { ...number, min: 0, max: 5 };
const options = { timestamps: true, id: false, strict: "throw" } as const;
const rid = { ...text, match: /^R\d{3}$/ };
const did = { ...text, match: /^D\d{4}$/ };
const restaurantSchema = new Schema(
  {
    id: { ...rid, unique: true, immutable: true },
    name: text,
    city: { ...text, enum: cities },
    cuisine: text,
    description: text,
    lat: { ...number, min: -90, max: 90 },
    lng: { ...number, min: -180, max: 180 },
    rating,
    open_hours: text,
    is_open: flag,
    price_band: { ...uint, min: 1, max: 4 },
  },
  options,
);
restaurantSchema.index({ city: 1, is_open: 1, cuisine: 1, rating: -1 });
export const Restaurant = model("Restaurant", restaurantSchema);
const dishSchema = new Schema(
  {
    id: { ...did, unique: true, immutable: true },
    restaurant_id: rid,
    name: text,
    veg_type: { ...text, enum: vegTypes },
    jain_friendly: flag,
    spice_level: { ...uint, max: 5 },
    allergens: [{ type: String, enum: allergens }],
    price: { ...uint, min: 1 },
    prep_minutes: { ...uint, min: 1 },
    rating,
  },
  options,
);
dishSchema.index({ restaurant_id: 1, veg_type: 1, price: 1 });
export const Dish = model("Dish", dishSchema);
export const User = model(
  "User",
  new Schema(
    {
      name: { type: String, maxlength: 80 },
      syntheticAddress: { type: Boolean, default: false, immutable: true },
      revision: { ...uint, default: 0 },
      commerceSeq: Number,
      sessionHash: { type: String, unique: true, sparse: true, select: false },
      sessionExpiresAt: Date,
      email: { type: String, lowercase: true, unique: true, sparse: true },
      passwordHash: { type: String, select: false },
      tokenHash: { type: String, unique: true, sparse: true, select: false },
      tokenExpiresAt: Date,
      diet: { ...text, enum: diets },
      allergens: [{ type: String, enum: allergens }],
      city: { ...text, enum: cities },
      budget: { ...uint, min: 1, max: 1000000, required: false },
      address: {
        type: new Schema(
          {
            line: text,
            lat: { ...number, min: -90, max: 90 },
            lng: { ...number, min: -180, max: 180 },
          },
          { _id: false },
        ),
      },
    },
    options,
  ),
);
const owner = {
  type: Schema.Types.ObjectId,
  ref: "User",
  required: true,
  immutable: true,
} as const;
const item = new Schema(
  { dish_id: did, quantity: { ...uint, min: 1 }, price: uint },
  { _id: false },
);
const limits = new Schema(
  {
    diet: { type: String, enum: diets },
    allergens: [{ type: String, enum: allergens }],
    budget: Number,
    max_eta_minutes: Number,
  },
  { _id: false },
);
export const Cart = model(
  "Cart",
  new Schema(
    {
      userId: { ...owner, unique: true },
      restaurant_id: { ...rid, required: false },
      items: [item],
      restrictions: limits,
    },
    { ...options, versionKey: "version", optimisticConcurrency: true },
  ),
);
const orderSchema = new Schema(
  {
    userId: owner,
    snapshot: { type: Schema.Types.Mixed, immutable: true },
    history: [
      new Schema(
        {
          status: { ...text, enum: statuses },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
    ],
    nextAt: Date,
    restaurant_id: { ...rid, immutable: true },
    items: {
      type: [item],
      immutable: true,
      validate: (v: unknown[]) => v.length > 0,
    },
    total: { ...uint, immutable: true },
    status: { ...text, enum: statuses, default: "PLACED" },
    confirmationId: { ...text, unique: true },
    cartVersion: uint,
  },
  options,
);
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ nextAt: 1, status: 1 });
export const Order = model("Order", orderSchema);
const confirmationSchema = new Schema(
  {
    userId: owner,
    confirmationId: { ...text, unique: true },
    profileRevision: { ...uint, default: 0 },
    invalidatedAt: Date,
    binding: String,
    restrictions: limits,
    cartId: { type: Schema.Types.ObjectId, ref: "Cart", required: true },
    cartVersion: uint,
    total: uint,
    expiresAt: { type: Date, required: true, expires: 0 },
    usedAt: Date,
    secondConfirmedAt: Date,
  },
  options,
);
confirmationSchema.index({ userId: 1, cartId: 1, cartVersion: 1 });
export const Confirmation = model("Confirmation", confirmationSchema);

const conversationSchema = new Schema(
  {
    userId: { ...owner, unique: true },
    revision: { ...uint, default: 0 },
    stage: {
      type: String,
      default: "DRAFT",
      enum: [
        "DRAFT",
        "AWAITING_CONFIRMATION",
        "AWAITING_HIGH_VALUE_CONFIRMATION",
        "PLACING",
        "PLACED",
        "CANCELLED_OR_EXPIRED",
      ],
    },
    busyUntil: Date,
    placementDigest: String,
    restrictions: Schema.Types.Mixed,
    preview: Schema.Types.Mixed,
    sealed: { type: String, select: false },
    profileRevision: Number,
    lastOrder: Schema.Types.Mixed,
    suggestion: Schema.Types.Mixed,
    language: String,
  },
  options,
);
export const Conversation = model("Conversation", conversationSchema);
const messageSchema = new Schema(
  {
    userId: owner,
    conversationId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
      ref: "Conversation",
    },
    revision: uint,
    role: { ...text, enum: ["user", "assistant"] },
    text: { type: String, required: true, maxlength: 4000 },
    pick: Schema.Types.Mixed,
    activity: [new Schema({ name: text, summary: text }, { _id: false })],
    usage: [
      new Schema(
        { input: uint, output: uint, estimatedUsd: Number },
        { _id: false },
      ),
    ],
  },
  options,
);
messageSchema.index(
  { userId: 1, conversationId: 1, revision: -1, role: 1 },
  { unique: true },
);
export const Message = model("Message", messageSchema);
