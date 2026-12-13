import { z } from "zod";

export const languageCodeSchema = z.enum(["fa-AF", "ps-AF", "en"]);
export type LanguageCode = z.infer<typeof languageCodeSchema>;

export const userRoleSchema = z.enum([
  "PLAYER",
  "TEAM_MANAGER",
  "REFEREE",
  "VENUE_STAFF",
  "COMPETITION_ADMIN",
  "VENUE_OWNER",
  "PLATFORM_ADMIN",
]);
export type UserRole = z.infer<typeof userRoleSchema>;
export const clientPlatformSchema = z.enum(["MOBILE", "WEB"]);

export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(12)
  .regex(/^[A-Za-z0-9_]+$/, "Username may contain only letters, numbers, and underscore.");

export const phoneInputSchema = z
  .string()
  .trim()
  .min(9)
  .max(20)
  .regex(/^\+?[0-9\s()-]+$/, "Invalid phone number.");

export const passwordSchema = z.string().min(8).max(128);

export const newPasswordSchema = passwordSchema
  .regex(/\p{L}/u, "Password must include at least one letter.")
  .regex(/\p{N}/u, "Password must include at least one number.")
  .regex(
    /[^\p{L}\p{N}\s]/u,
    "Password must include at least one special character.",
  );

export const registerRequestSchema = z.object({
  clientPlatform: clientPlatformSchema.optional(),
  username: usernameSchema,
  phone: phoneInputSchema.optional().or(z.literal("")),
  password: newPasswordSchema,
  confirmPassword: newPasswordSchema,
  preferredLanguage: languageCodeSchema.default("fa-AF"),
}).superRefine((value, ctx) => {
  if (value.password !== value.confirmPassword) {
    ctx.addIssue({
      code: "custom",
      path: ["confirmPassword"],
      message: "Passwords do not match.",
    });
  }
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const paidRoleSchema = z.enum(["VENUE_OWNER", "TEAM_MANAGER", "COMPETITION_ADMIN"]);
export type PaidRole = z.infer<typeof paidRoleSchema>;

export const selfAssignableRoleSchema = paidRoleSchema;
export type SelfAssignableRole = PaidRole;

export const roleSubscriptionStatusSchema = z.enum(["NONE", "PENDING", "ACTIVE", "EXPIRED", "CANCELLED"]);
export type RoleSubscriptionStatus = z.infer<typeof roleSubscriptionStatusSchema>;

export const roleSubscriptionRequestSchema = z.object({
  expectedMonthlyPriceAfn: z.number().int().positive().max(1_000_000).optional(),
  paymentReference: z.string().trim().max(120).optional().or(z.literal("")),
});
export type RoleSubscriptionRequest = z.infer<typeof roleSubscriptionRequestSchema>;

export const accountProfileUpdateRequestSchema = z.object({
  displayName: z.string().trim().max(80).optional().or(z.literal("")),
  profileImageUrl: z.string().trim().url().refine((value) => value.startsWith("https://"), "Use an HTTPS image URL.").optional().or(z.literal("")),
  age: z.number().int().min(1).max(120).nullable().optional(),
  phone: phoneInputSchema.optional().or(z.literal("")),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  bio: z.string().trim().max(280).optional().or(z.literal("")),
  defaultLatitude:z.number().finite().min(-90).max(90).nullable().optional(),
  defaultLongitude:z.number().finite().min(-180).max(180).nullable().optional(),
}).superRefine((value,ctx)=>{
  if((value.defaultLatitude===undefined)!==(value.defaultLongitude===undefined)||
     (value.defaultLatitude===null)!==(value.defaultLongitude===null)){
    ctx.addIssue({code:"custom",path:["defaultLatitude"],
      message:"Default location latitude and longitude must be provided together or both cleared."});
  }
});
export type AccountProfileUpdateRequest = z.infer<typeof accountProfileUpdateRequestSchema>;

export const loginRequestSchema = z.object({
  clientPlatform: clientPlatformSchema.optional(),
  identifier: z.string().trim().min(3).max(320),
  password: passwordSchema,
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const passwordResetRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(320),
});
export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

export const passwordResetVerifySchema = z.object({
  requestId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});
export type PasswordResetVerifyRequest = z.infer<typeof passwordResetVerifySchema>;

/** A verified one-time reset token can update just the username, just the
 * password, or both. No changes / orphaned confirmation are rejected. */
export const passwordResetCompleteSchema = z.object({
  requestId: z.string().uuid(),
  resetToken: z.string().min(32),
  username: usernameSchema.optional(),
  password: newPasswordSchema.optional(),
  confirmPassword: newPasswordSchema.optional(),
}).superRefine((value, ctx) => {
  if (value.username === undefined && value.password === undefined) {
    ctx.addIssue({code:"custom",path:["username"],
      message:"Choose a username or password to update."});
  }
  if(value.password !== undefined && value.password !== value.confirmPassword){
    ctx.addIssue({code:"custom",path:["confirmPassword"],
      message:"Passwords do not match."});
  }
  if(value.password === undefined && value.confirmPassword !== undefined){
    ctx.addIssue({code:"custom",path:["confirmPassword"],
      message:"Password confirmation requires a new password."});
  }
});
export type PasswordResetCompleteRequest = z.infer<typeof passwordResetCompleteSchema>;

export type PasswordResetRequestResponse = {
  requestId: string;
  expiresAt: string;
  debugCode?: string;
};

export type PasswordResetVerifyResponse = {
  requestId: string;
  resetToken: string;
  resetTokenExpiresAt: string;
  username: string;
  email: string;
};

export const emailVerificationRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  password: passwordSchema,
});
export type EmailVerificationRequest = z.infer<typeof emailVerificationRequestSchema>;
export const emailVerificationConfirmSchema = z.object({
  requestId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/),
});
export type EmailVerificationConfirm = z.infer<typeof emailVerificationConfirmSchema>;
export type EmailVerificationRequestResponse = { requestId: string; expiresAt: string; debugCode?: string };

export const refreshRequestSchema = z.object({ refreshToken: z.string().min(32), clientPlatform: clientPlatformSchema.optional() });
export const logoutRequestSchema = refreshRequestSchema;

export const userDtoSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  username: z.string().nullable(),
  phone: z.string(),
  profileImageUrl: z.string().nullable(),
  age: z.number().int().min(1).max(120).nullable(),
  email: z.string().nullable(),
  emailVerified: z.boolean(),
  city: z.string().nullable(),
  bio: z.string().nullable(),
  defaultLatitude:z.number().min(-90).max(90).nullable(),
  defaultLongitude:z.number().min(-180).max(180).nullable(),
  preferredLanguage: languageCodeSchema,
  roles: z.array(userRoleSchema),
  status: z.enum(["ACTIVE", "SUSPENDED"]),
});
export type UserDto = z.infer<typeof userDtoSchema>;

export const authResponseSchema = z.object({
  clientPlatform: clientPlatformSchema.optional(),
  accessToken: z.string(),
  refreshToken: z.string(),
  accessTokenExpiresAt: z.string(),
  refreshTokenExpiresAt: z.string(),
  user: userDtoSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm time.");

/** Venue owners explicitly declare amenities. Empty means not yet listed. */
export const venueAmenitySchema=z.enum([
  "LIGHTING","PARKING","CHANGING_ROOM","SHOWERS","TOILETS",
  "SEATING","DRINKING_WATER","EQUIPMENT_RENTAL",
]);
export type VenueAmenity=z.infer<typeof venueAmenitySchema>;
export const venueAmenitiesSchema=z.array(venueAmenitySchema).max(8).refine(
  values=>new Set(values).size===values.length,"Duplicate amenities are not allowed.",
);
export const venueAreaInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  defaultSessionDurationMinutes: z.number().int().min(30).max(240),
  basePriceAfn: z.number().int().min(0).max(1_000_000),
});
export type VenueAreaInput = z.infer<typeof venueAreaInputSchema>;

export const venueOpeningHourInputSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  isClosed: z.boolean(),
  opensAt: hhmmSchema.nullable(),
  closesAt: hhmmSchema.nullable(),
}).superRefine((value, ctx) => {
  if (!value.isClosed && (!value.opensAt || !value.closesAt)) {
    ctx.addIssue({ code: "custom", message: "Open days require opening and closing times." });
  }
  if (!value.isClosed && value.opensAt && value.closesAt && value.opensAt >= value.closesAt) {
    ctx.addIssue({ code: "custom", message: "Closing time must be after opening time." });
  }
});
export type VenueOpeningHourInput = z.infer<typeof venueOpeningHourInputSchema>;

const openingHoursSchema = z.array(venueOpeningHourInputSchema).length(7).superRefine((hours, ctx) => {
  const days = new Set(hours.map((item) => item.dayOfWeek));
  if (days.size !== 7) ctx.addIssue({ code: "custom", message: "Opening hours must contain each weekday exactly once." });
});

export const ownerVenueSetupRequestSchema = z.object({
  venue: z.object({
    name: z.string().trim().min(2).max(120),
    publicPhone: phoneInputSchema,
    whatsappPhone: phoneInputSchema.optional().or(z.literal("")),
    province: z.string().trim().min(2).max(80),
    city: z.string().trim().min(2).max(80),
    address: z.string().trim().min(5).max(240),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
  }),
  areas: z.array(venueAreaInputSchema).length(1, "A venue owner account can manage exactly one court."),
  openingHours: openingHoursSchema,
});
export type OwnerVenueSetupRequest = z.infer<typeof ownerVenueSetupRequestSchema>;

export const venueAreaDtoSchema = venueAreaInputSchema.extend({
  id: z.string().uuid(),
});
export type VenueAreaDto = z.infer<typeof venueAreaDtoSchema>;

export const venueOpeningHourDtoSchema = venueOpeningHourInputSchema;

export const ownerVenueDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  publicPhone: z.string(),
  whatsappPhone: z.string().nullable(),
  province: z.string(),
  city: z.string(),
  address: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  timezone: z.string(),
  bookingMode: z.enum(["INSTANT","APPROVAL"]),
  onlineBookingEnabled: z.boolean(),
  minimumBookingNoticeMinutes: z.number().int().min(0).max(10_080),
  maximumAdvanceBookingDays: z.number().int().min(1).max(180),
  cancellationPolicy: z.string(),
  amenities:venueAmenitiesSchema,
  houseRules:z.string().nullable(),
  verificationStatus: z.enum(["PENDING","VERIFIED","REJECTED"]),
  status: z.enum(["DRAFT", "READY", "ACTIVE", "SUSPENDED"]),
  setupCompletedAt: z.string().nullable(),
  areas: z.array(venueAreaDtoSchema).max(1),
  openingHours: z.array(venueOpeningHourDtoSchema),
});
export type OwnerVenueDto = z.infer<typeof ownerVenueDtoSchema>;

export const venueSubscriptionStateSchema = z.enum(["NOT_STARTED", "TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"]);
export type VenueSubscriptionState = z.infer<typeof venueSubscriptionStateSchema>;

export const venueSubscriptionAccessModeSchema = z.enum(["NONE", "FULL", "CONTINUITY"]);
export type VenueSubscriptionAccessMode = z.infer<typeof venueSubscriptionAccessModeSchema>;

export const venueSubscriptionDtoSchema = z.object({
  state: venueSubscriptionStateSchema,
  accessMode: venueSubscriptionAccessModeSchema,
  canCreateBookableInventory: z.boolean(),
  canServiceExistingBookings: z.boolean(),
  trialStartedAt: z.string().nullable(),
  trialEndsAt: z.string().nullable(),
  activeUntil: z.string().nullable(),
  remainingSeconds: z.number().int().min(0).nullable(),
});
export type VenueSubscriptionDto = z.infer<typeof venueSubscriptionDtoSchema>;

export const ownerOnboardingStatusSchema = z.object({
  setupComplete: z.boolean(),
  venue: ownerVenueDtoSchema.nullable(),
  subscription: venueSubscriptionDtoSchema,
});
export type OwnerOnboardingStatus = z.infer<typeof ownerOnboardingStatusSchema>;

export const ownerVenueSettingsUpdateRequestSchema = z.object({
  expectedRevision:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  publicPhone: phoneInputSchema,
  whatsappPhone: phoneInputSchema.optional().or(z.literal("")),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  courtName: z.string().trim().min(1).max(80),
  defaultSessionDurationMinutes: z.number().int().min(30).max(240),
  basePriceAfn: z.number().int().min(0).max(1_000_000),
  bookingMode: z.enum(["INSTANT","APPROVAL"]),
  onlineBookingEnabled: z.boolean(),
  minimumBookingNoticeMinutes: z.number().int().min(0).max(10_080),
  maximumAdvanceBookingDays: z.number().int().min(1).max(180),
  cancellationPolicy: z.string().trim().min(8).max(1_000),
  amenities:venueAmenitiesSchema.optional(),
  houseRules:z.string().trim().max(1_000).nullable().optional(),
}).superRefine((value,ctx)=>{
  if((value.latitude===null)!==(value.longitude===null)){
    ctx.addIssue({code:"custom",path:["latitude"],message:"Latitude and longitude must be provided together."});
  }
});
export type OwnerVenueSettingsUpdateRequest = z.infer<typeof ownerVenueSettingsUpdateRequestSchema>;

export const ownerVenueSettingsDtoSchema = z.object({
  revision:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  venueId: z.string().uuid(),
  identityLocked: z.boolean(),
  name: z.string(),
  province: z.string(),
  city: z.string(),
  address: z.string(),
  publicPhone: z.string(),
  whatsappPhone: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  timezone: z.string(),
  bookingMode: z.enum(["INSTANT","APPROVAL"]),
  onlineBookingEnabled: z.boolean(),
  minimumBookingNoticeMinutes: z.number().int().min(0),
  maximumAdvanceBookingDays: z.number().int().min(1),
  cancellationPolicy: z.string(),
  amenities:venueAmenitiesSchema,
  houseRules:z.string().nullable(),
  verificationStatus: z.enum(["PENDING","VERIFIED","REJECTED"]),
  venueStatus: z.enum(["DRAFT","READY","ACTIVE","SUSPENDED"]),
  court: z.object({
    id: z.string().uuid(),
    name: z.string(),
    defaultSessionDurationMinutes: z.number().int(),
    basePriceAfn: z.number().int(),
  }),
  subscription: venueSubscriptionDtoSchema,
});
export type OwnerVenueSettingsDto = z.infer<typeof ownerVenueSettingsDtoSchema>;

export const venueRefereeGrantRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(80),
});
export type VenueRefereeGrantRequest = z.infer<typeof venueRefereeGrantRequestSchema>;



export const dateOnlySchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Use a real calendar date.");
export const isoDateTimeSchema = z.string()
  .refine((value) => /(Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)), "Use an ISO datetime with timezone.");

export const venueRefereeDtoSchema = z.object({
  venueId: z.string().uuid(),
  userId: z.string().uuid(),
  displayName: z.string(),
  username: z.string().nullable(),
  phone: z.string(),
  assignedAt: isoDateTimeSchema,
});
export type VenueRefereeDto = z.infer<typeof venueRefereeDtoSchema>;

export const roleSubscriptionOfferDtoSchema = z.object({
  role: paidRoleSchema,
  monthlyPriceAfn: z.number().int().positive(),
  status: roleSubscriptionStatusSchema,
  requestedAt: isoDateTimeSchema.nullable(),
  activeUntil: isoDateTimeSchema.nullable(),
});
export type RoleSubscriptionOfferDto = z.infer<typeof roleSubscriptionOfferDtoSchema>;

export const adminRoleSubscriptionDtoSchema = z.object({
  userId: z.string().uuid(),
  username: z.string().nullable(),
  displayName: z.string(),
  role: paidRoleSchema,
  monthlyPriceAfn: z.number().int().positive(),
  currentMonthlyPriceAfn:z.number().int().positive().optional(),
  status: roleSubscriptionStatusSchema,
  requestedAt: isoDateTimeSchema.nullable(),
  activeUntil: isoDateTimeSchema.nullable(),
  paymentReference: z.string().nullable(),
});
export type AdminRoleSubscriptionDto = z.infer<typeof adminRoleSubscriptionDtoSchema>;

export const paidRolePriceUpdateSchema = z.object({monthlyPriceAfn:z.number().int().min(1).max(1_000_000),expectedMonthlyPriceAfn:z.number().int().min(1).max(1_000_000).optional()});
export type PaidRolePriceUpdate = z.infer<typeof paidRolePriceUpdateSchema>;

export const adminRoleSubscriptionActivationRequestSchema = z.object({
  expectedMonthlyPriceAfn:z.number().int().positive().max(1_000_000).optional(),
  months: z.number().int().min(1).max(24).default(1),
  paymentReference: z.string().trim().min(3).max(120),
});
export type AdminRoleSubscriptionActivationRequest = z.infer<typeof adminRoleSubscriptionActivationRequestSchema>;

export const venueVerificationStatusSchema = z.enum(["PENDING", "VERIFIED", "REJECTED"]);
export type VenueVerificationStatus = z.infer<typeof venueVerificationStatusSchema>;

export const subscriptionPaymentStatusSchema = z.enum(["RECORDED", "VOIDED"]);
export type SubscriptionPaymentStatus = z.infer<typeof subscriptionPaymentStatusSchema>;

export const subscriptionPaymentDtoSchema = z.object({
  id: z.string().uuid(),
  venueId: z.string().uuid(),
  amountAfn: z.number().int().min(0),
  periodStartsAt: isoDateTimeSchema,
  periodEndsAt: isoDateTimeSchema,
  provider: z.string(),
  providerReference: z.string().nullable(),
  status: subscriptionPaymentStatusSchema,
  note: z.string().nullable(),
  createdAt: isoDateTimeSchema,
});
export type SubscriptionPaymentDto = z.infer<typeof subscriptionPaymentDtoSchema>;

export const platformSettingsDtoSchema = z.object({
  monthlyPriceAfn: z.number().int().min(0),
  annualPriceAfn: z.number().int().min(0),
  trialDurationHours: z.number().int().min(1).max(720),
  featureFlags: z.record(z.string(), z.boolean()),
  notificationTemplates: z.record(z.string(), z.string()),
  updatedAt: isoDateTimeSchema,
});
export type PlatformSettingsDto = z.infer<typeof platformSettingsDtoSchema>;

export const ownerBillingSummarySchema = z.object({
  venueId: z.string().uuid(),
  verificationStatus: z.enum(["PENDING","VERIFIED","REJECTED"]),
  subscription: venueSubscriptionDtoSchema,
  settings: platformSettingsDtoSchema,
  payments: z.array(subscriptionPaymentDtoSchema),
  canReactivate: z.boolean(),
});
export type OwnerBillingSummary = z.infer<typeof ownerBillingSummarySchema>;

export const ownerAnalyticsDailyPointSchema = z.object({
  date: dateOnlySchema,
  bookingCount: z.number().int().min(0),
  confirmedBookingCount: z.number().int().min(0),
  cancelledBookingCount: z.number().int().min(0),
  revenueAfn: z.number().int().min(0),
  bookedMinutes: z.number().int().min(0),
  scheduledMinutes: z.number().int().min(0),
  occupancyRate: z.number().min(0).max(1),
});
export type OwnerAnalyticsDailyPoint = z.infer<typeof ownerAnalyticsDailyPointSchema>;

export const ownerAnalyticsWeekdayPointSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  bookingCount: z.number().int().min(0),
  revenueAfn: z.number().int().min(0),
  bookedMinutes: z.number().int().min(0),
  scheduledMinutes: z.number().int().min(0),
  occupancyRate: z.number().min(0).max(1),
});
export type OwnerAnalyticsWeekdayPoint = z.infer<typeof ownerAnalyticsWeekdayPointSchema>;

export const ownerAnalyticsHourPointSchema = z.object({
  hour: z.number().int().min(0).max(23),
  bookingCount: z.number().int().min(0),
  revenueAfn: z.number().int().min(0),
});
export type OwnerAnalyticsHourPoint = z.infer<typeof ownerAnalyticsHourPointSchema>;

export const ownerAnalyticsCancellationReasonSchema = z.object({
  reason: z.string(),
  count: z.number().int().min(0),
});
export type OwnerAnalyticsCancellationReason = z.infer<typeof ownerAnalyticsCancellationReasonSchema>;

export const ownerAnalyticsComparisonSchema = z.object({
  previousFrom: dateOnlySchema,
  previousTo: dateOnlySchema,
  revenueChangeRate: z.number().nullable(),
  bookingChangeRate: z.number().nullable(),
  occupancyChangeRate: z.number().nullable(),
  cancellationRateDelta: z.number(),
});
export type OwnerAnalyticsComparison = z.infer<typeof ownerAnalyticsComparisonSchema>;

export const ownerAnalyticsResponseSchema = z.object({
  venueId:z.string().uuid().optional(),
  operational:z.object({
    confirmedValueAfn:z.number().int().nonnegative(),pendingValueAfn:z.number().int().nonnegative(),
    endedConfirmed:z.number().int().nonnegative(),completedAttendance:z.number().int().nonnegative(),
    noShows:z.number().int().nonnegative(),unknownAttendance:z.number().int().nonnegative(),
    checkedIn:z.number().int().nonnegative(),
    unlinkedRecords:z.number().int().nonnegative(),
    registeredBookingCount:z.number().int().nonnegative(),
  }).optional(),
  from: dateOnlySchema,
  to: dateOnlySchema,
  generatedAt: isoDateTimeSchema,

  bookingCount: z.number().int().min(0),
  confirmedBookingCount: z.number().int().min(0),
  cancelledBookingCount: z.number().int().min(0),
  onlineBookingCount: z.number().int().min(0),
  manualBookingCount: z.number().int().min(0),
  onlineBookingShare: z.number().min(0).max(1),
  confirmedRate: z.number().min(0).max(1),
  cancellationRate: z.number().min(0).max(1),

  grossBookingValueAfn: z.number().int().min(0),
  cancelledBookingValueAfn: z.number().int().min(0),
  averageBookingValueAfn: z.number().int().min(0),
  revenuePerBookedHourAfn: z.number().int().min(0),

  bookedMinutes: z.number().int().min(0),
  availableMinutes: z.number().int().min(0),
  scheduledMinutes: z.number().int().min(0),
  competitionMinutes: z.number().int().min(0),
  blockedMinutes: z.number().int().min(0),
  remainingOpenMinutes: z.number().int().min(0),
  occupancyRate: z.number().min(0).max(1),
  productiveUtilizationRate: z.number().min(0).max(1),
  blockedRate: z.number().min(0).max(1),

  uniqueCustomerCount: z.number().int().min(0),
  repeatCustomerCount: z.number().int().min(0),
  repeatCustomerRate: z.number().min(0).max(1),
  averageBookingsPerCustomer: z.number().min(0),

  promotionCount: z.number().int().min(0),
  promotionBookingCount: z.number().int().min(0),
  promotionRevenueAfn: z.number().int().min(0),
  discountGrantedAfn: z.number().int().min(0),
  averageDiscountPercent: z.number().min(0).max(100),

  followerCount: z.number().int().min(0),
  newFollowerCount: z.number().int().min(0),
  postCount: z.number().int().min(0),
  postLikeCount: z.number().int().min(0),
  postCommentCount: z.number().int().min(0),
  engagementPerPost: z.number().min(0),

  competitionCount: z.number().int().min(0),
  activeCompetitionCount: z.number().int().min(0),
  completedCompetitionCount: z.number().int().min(0),
  competitionTeamCount: z.number().int().min(0),
  competitionMatchCount: z.number().int().min(0),
  competitionFeesCollectedAfn: z.number().int().min(0),

  peakDayOfWeek: z.number().int().min(0).max(6).nullable(),
  peakHour: z.number().int().min(0).max(23).nullable(),
  bestRevenueDate: dateOnlySchema.nullable(),

  comparison: ownerAnalyticsComparisonSchema,
  daily: z.array(ownerAnalyticsDailyPointSchema),
  weekdays: z.array(ownerAnalyticsWeekdayPointSchema),
  hours: z.array(ownerAnalyticsHourPointSchema),
  cancellationReasons: z.array(ownerAnalyticsCancellationReasonSchema),
});
export type OwnerAnalyticsResponse = z.infer<typeof ownerAnalyticsResponseSchema>;

export const adminSubscriptionActivationRequestSchema = z.object({
  months: z.number().int().min(1).max(24),
  amountAfn: z.number().int().min(1).max(100_000_000),
  provider: z.string().trim().min(1).max(40).default("MANUAL"),
  providerReference: z.string().trim().min(3).max(120),
  note: z.string().trim().max(500).optional().or(z.literal("")),
});
export type AdminSubscriptionActivationRequest = z.infer<typeof adminSubscriptionActivationRequestSchema>;

export const adminTrialExtensionRequestSchema = z.object({
  hours: z.number().int().min(1).max(720),
  reason: z.string().trim().min(3).max(500),
});
export type AdminTrialExtensionRequest = z.infer<typeof adminTrialExtensionRequestSchema>;

export const adminVenueActionRequestSchema = z.object({
  action: z.enum(["VERIFY", "REJECT", "SUSPEND", "RESTORE"]),
  reason: z.string().trim().min(3).max(500),
});
export type AdminVenueActionRequest = z.infer<typeof adminVenueActionRequestSchema>;

export const adminUserStatusRequestSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED"]),
  reason: z.string().trim().min(3).max(500),
});
export type AdminUserStatusRequest = z.infer<typeof adminUserStatusRequestSchema>;

/** The ledger reports manually recorded subscription receipts only.
 * It is NOT a payment-processor reconciliation or verified bank balance. */
export const adminSubscriptionDirectoryFilterSchema=z.object({
 kind:z.enum(["VENUE","PAID_ROLE","EXTRA_TEAM"]),
 status:z.enum(["PENDING","ACTIVE","EXPIRED","CANCELLED","TRIAL","NOT_STARTED"]).optional(),
 q:z.string().trim().max(100).optional(),
 page:z.coerce.number().int().min(1).max(100000).default(1),
 pageSize:z.coerce.number().int().min(10).max(100).default(20),
});
export type AdminSubscriptionDirectoryFilter=z.infer<typeof adminSubscriptionDirectoryFilterSchema>;
export const adminBillingKindSchema=z.enum(["VENUE","PAID_ROLE","EXTRA_TEAM"]);
export const adminBillingStateSchema=z.enum(["RECORDED","VOIDED"]);
export const adminBillingReconciliationStateSchema=z.enum(["UNREVIEWED","MATCHED","DISCREPANCY"]);
export const adminBillingReconcileSchema=z.object({kind:adminBillingKindSchema,verifiedAmountAfn:z.number().int().min(0).max(100_000_000),evidenceReference:z.string().trim().min(3).max(120),reason:z.string().trim().min(3).max(500),expectedReviewId:z.string().uuid().nullable()}).strict();
export type AdminBillingReconcile=z.infer<typeof adminBillingReconcileSchema>;
export const adminBillingFiltersSchema=z.object({
  reconciliation:adminBillingReconciliationStateSchema.optional(),
  kind:adminBillingKindSchema.optional(),
  status:adminBillingStateSchema.optional(),
  q:z.string().trim().max(100).optional(),
  from:dateOnlySchema.optional(),
  to:dateOnlySchema.optional(),
  page:z.coerce.number().int().min(1).max(100000).default(1),
  pageSize:z.coerce.number().int().min(10).max(100).default(25),
}).refine(f=>!f.from||!f.to||f.from<=f.to,{message:"From must not exceed To"});
export type AdminBillingFilters=z.infer<typeof adminBillingFiltersSchema>;
export const adminBillingReceiptSchema=z.object({
  id:z.string().uuid(),kind:adminBillingKindSchema,targetId:z.string().uuid(),
  accountName:z.string(),description:z.string(),amountAfn:z.number().int().min(0),
  status:adminBillingStateSchema,provider:z.string(),providerReference:z.string().nullable(),
  periodStartsAt:isoDateTimeSchema,periodEndsAt:isoDateTimeSchema,
  createdAt:isoDateTimeSchema,recordedByUserId:z.string().uuid(),voidedAt:isoDateTimeSchema.nullable(),
  reconciliation:z.object({state:adminBillingReconciliationStateSchema,reviewId:z.string().uuid().nullable(),verifiedAmountAfn:z.number().int().min(0).nullable(),reviewedAt:isoDateTimeSchema.nullable()}).optional(),
});
export type AdminBillingReceipt=z.infer<typeof adminBillingReceiptSchema>;
export const adminBillingSummarySchema=z.object({
  period:z.object({from:dateOnlySchema.optional(),to:dateOnlySchema.optional()}),
  recordedTotalAfn:z.number().int().min(0),voidedTotalAfn:z.number().int().min(0),
  byKind:z.array(z.object({kind:adminBillingKindSchema,recordedAfn:z.number().int().min(0),
    recordedCount:z.number().int().min(0),voidedCount:z.number().int().min(0)})),
  attention:z.object({pendingPaidRoles:z.number().int().min(0),
    pendingExtraTeams:z.number().int().min(0),expiringVenues7d:z.number().int().min(0),
    expiringPaidRoles7d:z.number().int().min(0),expiringExtraTeams7d:z.number().int().min(0)}),
  reconciliation:z.object({unreviewedCount:z.number().int().min(0),matchedCount:z.number().int().min(0),discrepancyCount:z.number().int().min(0),unreviewedAfn:z.number().int().min(0),differenceAfn:z.number().int()}).optional(),
  scope:z.literal("MANUAL_RECORDED_RECEIPTS_ONLY"),
  historicalCoverage:z.literal("ROLE_AND_EXTRA_TEAM_FROM_PHASE5_ONLY"),
});
export type AdminBillingSummary=z.infer<typeof adminBillingSummarySchema>;
export const adminBillingReportSchema=z.object({receipts:z.object({items:z.array(adminBillingReceiptSchema),total:z.number().int(),page:z.number().int(),pageSize:z.number().int(),hasMore:z.boolean()}),summary:adminBillingSummarySchema,generatedAt:isoDateTimeSchema});
export type AdminBillingReport=z.infer<typeof adminBillingReportSchema>;

// Phase 6: moderation, safety reports, support, announcements and notification health.
export const adminModerationKindSchema=z.enum(["POST","COMMENT","PROMOTION","REVIEW"]);
export const adminReportTargetSchema=z.enum(["USER","VENUE","POST","COMMENT","PROMOTION","REVIEW"]);
export const adminReportCategorySchema=z.enum(["INAPPROPRIATE_CONTENT","HARASSMENT","SPAM","FRAUD","FAKE_VENUE","OTHER"]);
export const adminReportCreateSchema=z.object({
  targetType:adminReportTargetSchema,targetId:z.string().uuid(),
  category:adminReportCategorySchema,description:z.string().trim().min(10).max(1500),
}).strict();
export const adminReportStatusSchema=z.enum(["OPEN","REVIEWING","RESOLVED","DISMISSED"]);
export const adminReportReviewSchema=z.object({
  status:adminReportStatusSchema.exclude(["OPEN"]),
  note:z.string().trim().min(3).max(1500),expectedUpdatedAt:isoDateTimeSchema.optional(),
}).strict();
export const supportTicketStatusSchema=z.enum(["OPEN","IN_PROGRESS","WAITING_FOR_USER","RESOLVED","CLOSED"]);
export const supportTicketCreateSchema=z.object({
  category:z.enum(["TECHNICAL","BOOKINGS","PAYMENTS","ACCOUNT","SAFETY","OTHER"]),
  subject:z.string().trim().min(5).max(160),
  description:z.string().trim().min(10).max(2000),
}).strict();
export const supportTicketUpdateSchema=z.object({
  status:supportTicketStatusSchema,
  priority:z.enum(["LOW","NORMAL","HIGH","URGENT"]),
  assignedToUserId:z.string().uuid().nullable(),
  note:z.string().trim().min(3).max(2000),expectedUpdatedAt:isoDateTimeSchema.optional(),
}).strict();
export const supportTicketMessageSchema=z.object({
  note:z.string().trim().min(3).max(2000),
}).strict();
export const adminAnnouncementCreateSchema=z.object({
  title:z.string().trim().min(3).max(160),
  body:z.string().trim().min(5).max(500),
  audience:z.enum(["ALL","USER","ROLE","CITY"]),
  audienceValue:z.string().trim().max(120).nullable(),
  scheduledAt:isoDateTimeSchema,
}).strict().superRefine((v,ctx)=>{
  if(v.audience==="ALL"&&v.audienceValue)ctx.addIssue({code:"custom",message:"ALL cannot take an audience value"});
  if(v.audience!=="ALL"&&!v.audienceValue)ctx.addIssue({code:"custom",message:"Audience target required"});
});
export const adminPhase6PageSchema=z.object({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  pageSize:z.coerce.number().int().min(10).max(100).default(25),
  status:z.string().trim().max(40).optional(),
  kind:z.string().trim().max(40).optional(),
  q:z.string().trim().max(100).optional(),
});
export const adminModerationActionSchema=z.object({
  action:z.enum(["HIDE","CLOSE","WARN"]),
  reason:z.string().trim().min(3).max(500),
}).strict();
export const adminDeliveryRetrySchema=z.object({
  reason:z.string().trim().min(3).max(500),
}).strict();
export type AdminPhase6Page=z.infer<typeof adminPhase6PageSchema>;

// Versioned administrative changes require a human-readable reason and
// the timestamp of the settings snapshot the administrator reviewed.
export const platformSettingsUpdateRequestSchema = z.object({
  monthlyPriceAfn: z.number().int().min(0).max(100_000_000),
  annualPriceAfn: z.number().int().min(0).max(1_000_000_000),
  trialDurationHours: z.number().int().min(1).max(720),
  featureFlags: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,59}$/), z.boolean())
    .refine(x=>Object.keys(x).length<=30,{message:"Too many feature flags"}),
  notificationTemplates: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,59}$/),
    z.string().trim().max(500)).refine(x=>Object.keys(x).length<=20,{message:"Too many templates"}),
  reason: z.string().trim().min(10).max(500),
  expectedUpdatedAt: isoDateTimeSchema,
}).strict();
export type PlatformSettingsUpdateRequest = z.infer<typeof platformSettingsUpdateRequestSchema>;

export const adminSupportNoteRequestSchema = z.object({
  targetType: z.enum(["USER", "VENUE"]),
  targetId: z.string().uuid(),
  note: z.string().trim().min(3).max(1000),
});
export type AdminSupportNoteRequest = z.infer<typeof adminSupportNoteRequestSchema>;

export const adminUserDtoSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  username: z.string().nullable(),
  phone: z.string(),
  status: z.enum(["ACTIVE", "SUSPENDED", "DELETED"]),
  roles: z.array(userRoleSchema),
  createdAt: isoDateTimeSchema,
});
export type AdminUserDto = z.infer<typeof adminUserDtoSchema>;



/** Phase 4 operations review is read-only for source-of-truth bookings,
 * competitions, rosters and referee assignments. Investigations are separate. */
export const adminOperationKindSchema=z.enum(["VENUE","TEAM","COMPETITION","REFEREE","RESERVATION"]);
export type AdminOperationKind=z.infer<typeof adminOperationKindSchema>;
export const adminOperationFiltersSchema=z.object({
  q:z.string().trim().max(100).optional(),
  status:z.string().regex(/^[A-Z_]{2,40}$/).optional(),
  verification:z.enum(["PENDING","VERIFIED","REJECTED"]).optional(),
  venueId:z.string().uuid().optional(),
  from:dateOnlySchema.optional(),
  to:dateOnlySchema.optional(),
  page:z.coerce.number().int().min(1).max(100000).default(1),
  pageSize:z.coerce.number().int().min(10).max(100).default(25),
  sort:z.enum(["newest","oldest"]).default("newest"),
}).refine(v=>!v.from||!v.to||v.from<=v.to,{message:"From must not exceed To"});
export type AdminOperationFilters=z.infer<typeof adminOperationFiltersSchema>;
export const adminOperationItemSchema=z.object({
  id:z.string().uuid(),kind:adminOperationKindSchema,title:z.string(),subtitle:z.string(),
  status:z.string(),secondaryStatus:z.string().nullable(),ownerName:z.string().nullable(),
  venueName:z.string().nullable(),location:z.string().nullable(),
  startsAt:isoDateTimeSchema.nullable(),createdAt:isoDateTimeSchema,
  warningCount:z.number().int().min(0),
});
export type AdminOperationItem=z.infer<typeof adminOperationItemSchema>;
export const adminOperationDetailSchema=z.object({
  item:adminOperationItemSchema,
  facts:z.array(z.object({label:z.string(),value:z.string()})),
  groups:z.array(z.object({
    title:z.string(),rows:z.array(z.object({
      id:z.string(),primary:z.string(),secondary:z.string(),status:z.string().nullable(),
    })),
  })),
  warnings:z.array(z.string()),
});
export type AdminOperationDetail=z.infer<typeof adminOperationDetailSchema>;
export const adminOperationPageSchema=z.object({
  items:z.array(adminOperationItemSchema),total:z.number().int().min(0),
  page:z.number().int().min(1),pageSize:z.number().int().min(10),hasMore:z.boolean(),
});
export const adminVenueDuplicateGroupSchema=z.object({
  key:z.string(),items:z.array(adminOperationItemSchema),count:z.number().int().min(2),
});
export const adminCaseTargetSchema=z.enum(["VENUE","TEAM","COMPETITION","REFEREE","RESERVATION"]);
export const adminCaseStateSchema=z.enum(["OPEN","UNDER_REVIEW","RESOLVED"]);
export const adminCaseDtoSchema=z.object({
  id:z.string().uuid(),targetType:adminCaseTargetSchema,targetId:z.string().uuid(),
  state:adminCaseStateSchema,reason:z.string(),note:z.string(),
  openedByUserId:z.string().uuid(),openedAt:isoDateTimeSchema,
  updatedAt:isoDateTimeSchema,closedAt:isoDateTimeSchema.nullable(),
});
export type AdminCaseDto=z.infer<typeof adminCaseDtoSchema>;
export const adminCaseCreateSchema=z.object({
  targetType:adminCaseTargetSchema,targetId:z.string().uuid(),
  reason:z.string().trim().min(3).max(500),note:z.string().trim().min(3).max(2000),
});
export const adminCaseUpdateSchema=z.object({
  state:adminCaseStateSchema,reason:z.string().trim().min(3).max(500),
  note:z.string().trim().min(3).max(2000),expectedUpdatedAt:isoDateTimeSchema.optional(),
});
export const adminCaseFilterSchema=z.object({
  state:adminCaseStateSchema.optional(),targetType:adminCaseTargetSchema.optional(),
  page:z.coerce.number().int().min(1).max(100000).default(1),
  pageSize:z.coerce.number().int().min(10).max(100).default(25),
});

export const adminUserDirectoryFilterSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "DELETED"]).optional(),
  role: userRoleSchema.or(z.literal("NORMAL_USER")).optional(),
  city: z.string().trim().min(1).max(80).optional(),
});
export type AdminUserDirectoryFilter = z.infer<typeof adminUserDirectoryFilterSchema>;

export const adminUserDetailDtoSchema = z.object({
  user: adminUserDtoSchema.extend({ city: z.string().nullable(), updatedAt: isoDateTimeSchema }),
  effectiveRoles: z.array(userRoleSchema),
  roleProvenance: z.array(z.object({
    role: userRoleSchema, source: z.enum(["EXPLICIT", "VENUE_ASSIGNMENT", "PAID_SUBSCRIPTION"]),
    detail: z.string().nullable(), assignedAt: isoDateTimeSchema.nullable(),
  })),
  conflicts: z.array(z.string()),
  subscriptions: z.array(z.object({
    kind: z.string(), role: z.string(), status: z.string(),
    activeUntil: isoDateTimeSchema.nullable(),
  })),
  teams: z.array(z.object({
    id: z.string().uuid(), name: z.string(), relationship: z.string(), status: z.string(),
  })),
  reservations: z.array(z.object({
    id: z.string().uuid(), venueName: z.string(), startsAt: isoDateTimeSchema,
    source: z.string(), status: z.string(), priceAfn: z.number().int(),
  })),
  activity: z.array(z.object({
    id: z.string().uuid(), action: z.string(), actorUserId: z.string().uuid().nullable(),
    createdAt: isoDateTimeSchema, metadata: z.record(z.string(), z.unknown()),
  })),
  sessions: z.object({ active: z.number().int(), total: z.number().int() }),
});
export type AdminUserDetailDto = z.infer<typeof adminUserDetailDtoSchema>;

export const adminUserNoteRequestSchema = z.object({
  note: z.string().trim().min(3).max(1000),
  reason: z.string().trim().min(3).max(500),
});
export const adminUserSessionRevokeRequestSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const adminVenueDtoSchema = z.object({
  id: z.string().uuid(),
  ownerUserId: z.string().uuid(),
  name: z.string(),
  province: z.string(),
  city: z.string(),
  address: z.string(),
  status: z.enum(["DRAFT", "READY", "ACTIVE", "SUSPENDED"]),
  verificationStatus: z.enum(["PENDING","VERIFIED","REJECTED"]),
  subscriptionState: venueSubscriptionStateSchema,
  trialEndsAt: isoDateTimeSchema.nullable(),
  activeUntil: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});
export type AdminVenueDto = z.infer<typeof adminVenueDtoSchema>;

// Admin Phase 7: bounded governance, privacy-safe CSV and operations checks.
export const adminAuditFilterSchema=z.object({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  pageSize:z.coerce.number().int().min(10).max(100).default(25),
  action:z.string().trim().max(100).optional(),
  targetType:z.string().trim().max(80).optional(),
  actorId:z.string().uuid().optional(),
  q:z.string().trim().max(100).optional(),
  from:dateOnlySchema.optional(),
  to:dateOnlySchema.optional(),
}).refine(v=>!v.from||!v.to||v.from<=v.to,{message:"Start date cannot be after end date"});
export type AdminAuditFilter=z.infer<typeof adminAuditFilterSchema>;
export const adminAuditPageSchema=z.object({
  items:z.array(z.lazy(()=>adminAuditLogDtoSchema)),
  page:z.number().int().positive(),
  pageSize:z.number().int().positive(),
  total:z.number().int().nonnegative(),
  hasMore:z.boolean(),
});
export const adminDiagnosticsSchema=z.object({
  generatedAt:isoDateTimeSchema,
  releaseGate:z.literal("MANUAL_APPROVAL_REQUIRED"),
  checks:z.array(z.object({
    key:z.string(),state:z.enum(["PASS","ATTENTION","UNKNOWN"]),
    detail:z.string(),
  })),
  counts:z.object({
    unresolvedReports:z.number().int().nonnegative(),
    openSupportTickets:z.number().int().nonnegative(),
    scheduledAnnouncements:z.number().int().nonnegative(),
    failedPushDeliveries:z.number().int().nonnegative(),
  }),
});
export type AdminDiagnostics=z.infer<typeof adminDiagnosticsSchema>;

export const adminAuditLogDtoSchema = z.object({
  id: z.string().uuid(),
  actorUserId: z.string().uuid().nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: isoDateTimeSchema,
});
export type AdminAuditLogDto = z.infer<typeof adminAuditLogDtoSchema>;

export const adminDashboardResponseSchema = z.object({
  generatedAt: isoDateTimeSchema,
  activeUsers: z.number().int().min(0),
  activeVenues: z.number().int().min(0),
  pendingVenueVerifications: z.number().int().min(0),
  trialVenues: z.number().int().min(0),
  paidVenues: z.number().int().min(0),
  expiredVenues: z.number().int().min(0),
  recordedPaymentsAfn: z.number().int().min(0),
  bookingGmvAfn: z.number().int().min(0),
});
export type AdminDashboardResponse = z.infer<typeof adminDashboardResponseSchema>;

/** Analytics money definitions:
 * recordedVenuePaymentsAfn: non-voided venue subscription ledger entries only;
 * bookingGmvAfn: CONFIRMED booking face value, NOT collected revenue.
 * Paid role and extra-team activation records have no financial ledger yet. */
export const adminAnalyticsDaysSchema = z.coerce.number().int().refine(
  value => [7,30,90,365].includes(value),"Days must be 7, 30, 90 or 365",
);
export type AdminAnalyticsDays = 7|30|90|365;
// Phase 62 business metrics are additive to the legacy dashboard contract.
const businessCount=z.number().int().min(0);
const businessPeriodMetrics=z.object({
  newUsers:businessCount,newVerifiedUsers:businessCount,engagedUsers:businessCount,
  newBookings:businessCount,confirmedBookings:businessCount,cancelledBookings:businessCount,pendingBookings:businessCount,
  onlineBookings:businessCount,posts:businessCount,likes:businessCount,comments:businessCount,follows:businessCount,reviews:businessCount,
  recordedRevenueAfn:businessCount,voidedReceiptsAfn:businessCount,venueRevenueAfn:businessCount,roleRevenueAfn:businessCount,extraTeamRevenueAfn:businessCount,
});
export const adminBusinessAnalyticsSchema=z.object({
  previousPeriod:z.object({from:dateOnlySchema,to:dateOnlySchema}),
  current:businessPeriodMetrics,previous:businessPeriodMetrics,
  daily:z.array(z.object({date:dateOnlySchema,recordedRevenueAfn:businessCount,newBookings:businessCount,engagementActions:businessCount})),
  attendance:z.object({completed:businessCount,noShow:businessCount,unknown:businessCount,checkedIn:businessCount}),
  revenueScope:z.literal("ALL_MANUAL_RECORDED_RECEIPTS"),
  engagementScope:z.literal("RETAINED_USER_ACTIONS_NOT_APP_SESSIONS"),
  comparisonScope:z.literal("EQUAL_KABUL_CALENDAR_WINDOWS_CURRENT_DAY_PARTIAL"),
});
export type AdminBusinessAnalytics=z.infer<typeof adminBusinessAnalyticsSchema>;
export const adminAnalyticsResponseSchema = z.object({
  business:adminBusinessAnalyticsSchema.optional(),
  generatedAt:isoDateTimeSchema,
  period:z.object({from:z.string(),to:z.string(),days:z.number().int(),timezone:z.literal("Asia/Kabul")}),
  totals:z.object({
    users:z.number().int().min(0),
    activeAccounts:z.number().int().min(0),
    venues:z.number().int().min(0),
    activeVenues:z.number().int().min(0),
    verifiedVenues:z.number().int().min(0),
    payingVenues:z.number().int().min(0),
    payingTeamManagers:z.number().int().min(0),
    activeExtraTeamSlots:z.number().int().min(0),
    trialStartedVenues:z.number().int().min(0),
    trialConvertedVenues:z.number().int().min(0),
    teams:z.number().int().min(0),
    activeCompetitions:z.number().int().min(0),
  }),
  metrics:z.object({
    newUsers:z.number().int().min(0),
    newVenues:z.number().int().min(0),
    newTeams:z.number().int().min(0),
    newCompetitions:z.number().int().min(0),
    confirmedBookings:z.number().int().min(0),
    onlineConfirmedBookings:z.number().int().min(0),
    bookingGmvAfn:z.number().min(0),
    recordedVenuePaymentsAfn:z.number().min(0),
    recordedVenuePaymentsCount:z.number().int().min(0),
  }),
  daily:z.array(z.object({
    date:z.string(),newUsers:z.number().int(),newVenues:z.number().int(),
    newTeams:z.number().int(),newCompetitions:z.number().int(),
    confirmedBookings:z.number().int(),
    bookingGmvAfn:z.number(),recordedVenuePaymentsAfn:z.number(),
  })),
  roleGrants:z.array(z.object({role:userRoleSchema,count:z.number().int().min(0)})),
  topProvinces:z.array(z.object({province:z.string(),venues:z.number().int().min(0)})),
  attention:z.object({
    pendingVenueVerifications:z.number().int().min(0),
    pendingRoleSubscriptions:z.number().int().min(0),
    pendingExtraTeamSlots:z.number().int().min(0),
    pendingBookings:z.number().int().min(0),
    expiringPaidVenues7d:z.number().int().min(0),
  }),
  revenueScope:z.literal("RECORDED_VENUE_PAYMENTS_ONLY"),
  gmvScope:z.literal("CONFIRMED_BOOKING_VALUE_NOT_CASH"),
});
export type AdminAnalyticsResponse=z.infer<typeof adminAnalyticsResponseSchema>;


export const bookingModeSchema = z.enum(["INSTANT", "APPROVAL"]);
export type BookingMode = z.infer<typeof bookingModeSchema>;

export const bookingStatusSchema = z.enum(["PENDING", "CONFIRMED", "CANCELLED"]);
export type BookingStatus = z.infer<typeof bookingStatusSchema>;

export const bookingSourceSchema = z.enum(["ONLINE", "MANUAL"]);
export type BookingSource = z.infer<typeof bookingSourceSchema>;

export const publicVenueDtoSchema = z.object({
  id: z.string().uuid(),
  whatsappPhone: z.string().nullable().optional(),
  name: z.string(),
  province: z.string(),
  city: z.string(),
  address: z.string(),
  publicPhone: z.string(),
  pageProfileImageUrl: z.string().nullable(),
  pageCoverImageUrl: z.string().nullable(),
  pageBio: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  timezone: z.string(),
  bookingMode: z.enum(["INSTANT","APPROVAL"]),
  onlineBookingEnabled: z.boolean(),
  minimumBookingNoticeMinutes: z.number().int().min(0),
  maximumAdvanceBookingDays: z.number().int().min(1),
  cancellationPolicy: z.string(),
  verificationStatus:venueVerificationStatusSchema,
  amenities:venueAmenitiesSchema,
  houseRules:z.string().nullable(),
  /** Regular weekly hours; special dates and timetable exceptions can override these. */
  openingHours:z.array(venueOpeningHourDtoSchema),
  areas: z.array(venueAreaDtoSchema),
});
export type PublicVenueDto = z.infer<typeof publicVenueDtoSchema>;
/** Public schedule changes exclude owner notes, IDs and unpublished draft timetables. */
export const publicVenueScheduleChangeSchema=z.object({
  date:dateOnlySchema,
  isClosed:z.boolean(),
  areaName:z.string().nullable(),
  periods:z.array(z.object({
    startsAt:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endsAt:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })),
});
export type PublicVenueScheduleChange=z.infer<typeof publicVenueScheduleChangeSchema>;
export const publicVenueScheduleChangesResponseSchema=z.object({
  venueId:z.string().uuid(),from:dateOnlySchema,to:dateOnlySchema,
  changes:z.array(publicVenueScheduleChangeSchema),
});
export type PublicVenueScheduleChangesResponse=z.infer<typeof publicVenueScheduleChangesResponseSchema>;

export const venueSearchSuggestionSchema=z.object({
  kind:z.enum(["VENUE","LOCATION"]),
  label:z.string(),
  detail:z.string(),
  query:z.string(),
});
export type VenueSearchSuggestion=z.infer<typeof venueSearchSuggestionSchema>;

export const venueDiscoveryResponseSchema=z.object({
  provinces:z.array(z.string()),
  suggestions:z.array(venueSearchSuggestionSchema),
  generatedAt:isoDateTimeSchema,
});
export type VenueDiscoveryResponse=z.infer<typeof venueDiscoveryResponseSchema>;

/** Directory filters use venue-local date and AM/PM presentation; server keeps HH:mm. */
/** Phase 5: verified booking reviews, venue-local saved times and exact slot alerts. */
export const venueReviewCreateSchema=z.object({
  bookingId:z.string().uuid(),
  rating:z.number().int().min(1).max(5),
  body:z.string().trim().max(500).default(""),
});
export type VenueReviewCreate=z.infer<typeof venueReviewCreateSchema>;
/** Public reviews prove eligibility but never reveal private booking identifiers. */
export const venueReviewDtoSchema=z.object({
  id:z.string().uuid(),
  venueId:z.string().uuid(),
  rating:z.number().int().min(1).max(5),
  body:z.string(),
  createdAt:isoDateTimeSchema,
  verified:z.literal(true),
  editedAt:isoDateTimeSchema.nullable().optional(),
  ownerReply:z.object({body:z.string(),updatedAt:isoDateTimeSchema}).nullable().optional(),
});
export type VenueReviewDto=z.infer<typeof venueReviewDtoSchema>;
export const venueReviewSortSchema=z.enum(["recent","highest","lowest"]);
export const venueReviewEditSchema=z.object({
  rating:z.number().int().min(1).max(5),body:z.string().trim().max(500),
  expectedEditedAt:isoDateTimeSchema.nullable(),
}).strict();
export const venueReviewReplySchema=z.object({body:z.string().trim().min(1).max(500),expectedReplyAt:isoDateTimeSchema.nullable(),expectedEditedAt:isoDateTimeSchema.nullable()}).strict();
export type VenueReviewEdit=z.infer<typeof venueReviewEditSchema>;
export type VenueReviewReply=z.infer<typeof venueReviewReplySchema>;
export const venueReviewFilterSchema=z.object({
  page:z.coerce.number().int().min(1).max(500).default(1),
  sort:venueReviewSortSchema.default("recent"),
  rating:z.coerce.number().int().min(1).max(5).optional(),
  unanswered:z.enum(["0","1"]).default("0"),
});
export type VenueReviewFilter=z.infer<typeof venueReviewFilterSchema>;
export type VenueReviewSort=z.infer<typeof venueReviewSortSchema>;
export const venueReviewSummarySchema=z.object({
  venueId:z.string().uuid(),
  averageRating:z.number().min(0).max(5),
  reviewCount:z.number().int().nonnegative(),
  ratingCounts:z.array(z.number().int().nonnegative()).length(5),
  page:z.number().int().positive(),
  hasMore:z.boolean(),
  reviews:z.array(venueReviewDtoSchema),
  reputation:z.object({replied:z.number().int().nonnegative(),unanswered:z.number().int().nonnegative(),recentCount:z.number().int().nonnegative(),recentAverage:z.number().nullable(),previousCount:z.number().int().nonnegative(),previousAverage:z.number().nullable()}).optional(),
});
export type VenueReviewSummary=z.infer<typeof venueReviewSummarySchema>;
/** Authenticated, per-user status: IDs are never present on public review pages. */
export const myVenueReviewsSchema=z.object({
  venueId:z.string().uuid(),
  reviewedBookingIds:z.array(z.string().uuid()),
  myReviews:z.array(venueReviewDtoSchema.extend({bookingId:z.string().uuid(),hidden:z.boolean()})).optional(),
  ineligibleBookingIds:z.array(z.string().uuid()).optional(),
});
export type MyVenueReviews=z.infer<typeof myVenueReviewsSchema>;

export const venueSavedTimeSchema=z.object({
  venueId:z.string().uuid(),
  preferredStart:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export type VenueSavedTime=z.infer<typeof venueSavedTimeSchema>;
export const venueSlotWatchCreateSchema=z.object({
  venueId:z.string().uuid(),
  areaId:z.string().uuid(),
  startsAt:isoDateTimeSchema,
});
export type VenueSlotWatchCreate=z.infer<typeof venueSlotWatchCreateSchema>;
export const venueSlotWatchDtoSchema=venueSlotWatchCreateSchema.extend({
  id:z.string().uuid(),
  expiresAt:isoDateTimeSchema,
});
export type VenueSlotWatchDto=z.infer<typeof venueSlotWatchDtoSchema>;

export const venueDirectorySortSchema=z.enum(["recommended","nearest","lowestPrice","mostFollowed","availableSoonest"]);
export const venueDirectoryFiltersSchema=z.object({
  date:dateOnlySchema,
  amenities:venueAmenitiesSchema.optional(),
  province:z.string().trim().max(80).optional(),
  q:z.string().trim().max(120).optional(),
  startTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  endTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  minPriceAfn:z.number().int().nonnegative().max(1_000_000).optional(),
  maxPriceAfn:z.number().int().nonnegative().max(1_000_000).optional(),
  availableOnly:z.boolean().default(false),
  sort:venueDirectorySortSchema.default("recommended"),
  latitude:z.number().finite().min(-90).max(90).optional(),
  longitude:z.number().finite().min(-180).max(180).optional(),
}).refine(v=>v.minPriceAfn===undefined||v.maxPriceAfn===undefined||v.minPriceAfn<=v.maxPriceAfn,{
  message:"Minimum price exceeds maximum price.",path:["maxPriceAfn"],
}).refine(v=>!v.startTime||!v.endTime||v.startTime<=v.endTime,{
  message:"Start time must be before end time.",path:["endTime"],
});
export type VenueDirectoryFilters=z.infer<typeof venueDirectoryFiltersSchema>;
export type VenueDirectorySort=z.infer<typeof venueDirectorySortSchema>;

export const publicVenueListResponseSchema = z.object({
  generatedAt: isoDateTimeSchema,
  venues: z.array(publicVenueDtoSchema),
});
export type PublicVenueListResponse = z.infer<typeof publicVenueListResponseSchema>;

export const availabilitySlotDtoSchema = z.object({
  venueId: z.string().uuid(),
  areaId: z.string().uuid(),
  areaName: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  priceAfn: z.number().int().min(0),
  originalPriceAfn: z.number().int().min(0).nullable(),
  promotionId: z.string().uuid().nullable(),
  currency: z.literal("AFN"),
  status: z.literal("AVAILABLE"),
});
export type AvailabilitySlotDto = z.infer<typeof availabilitySlotDtoSchema>;

/** Counts/prices come only from genuinely available matching slots. */
export const venueDirectoryResultSchema=z.object({
  venue:publicVenueDtoSchema,
  /** Verified review aggregate only; absent on older servers or unavailable review reads. */
  rating:z.object({averageRating:z.number().min(0).max(5),reviewCount:z.number().int().nonnegative()}).optional(),
  availableCount:z.number().int().nonnegative(),
  lowestPriceAfn:z.number().int().nonnegative().nullable(),
  earliestStartsAt:isoDateTimeSchema.nullable(),
  /** Up to three exact, presently bookable slots matching all directory filters. */
  nextSlots:z.array(availabilitySlotDtoSchema).max(3),
  distanceKm:z.number().nonnegative().nullable(),
  followerCount:z.number().int().nonnegative(),
});
export type VenueDirectoryResult=z.infer<typeof venueDirectoryResultSchema>;
export const venueDirectoryResponseSchema=z.object({
  date:dateOnlySchema,
  results:z.array(venueDirectoryResultSchema),
  generatedAt:isoDateTimeSchema,
});
export type VenueDirectoryResponse=z.infer<typeof venueDirectoryResponseSchema>;


/** Public status only: never expose player names, phone numbers, block reasons or booking sources. */
export const venueTimelineSlotDtoSchema = z.object({
  venueId: z.string().uuid(),
  areaId: z.string().uuid(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  priceAfn: z.number().int().min(0),
  originalPriceAfn: z.number().int().min(0).nullable(),
  promotionId: z.string().uuid().nullable(),
  status: z.enum(["AVAILABLE","PROMOTION","UNAVAILABLE","PAST","NOTICE_REQUIRED"]),
});
export type VenueTimelineSlotDto=z.infer<typeof venueTimelineSlotDtoSchema>;

export const venueAvailabilityResponseSchema = z.object({
  venue: publicVenueDtoSchema,
  date: dateOnlySchema,
  generatedAt: isoDateTimeSchema,
  live: z.literal(true),
  slots: z.array(availabilitySlotDtoSchema),
  // Optional for compatibility with already cached availability responses.
  timeline: z.array(venueTimelineSlotDtoSchema).optional(),
});
export type VenueAvailabilityResponse = z.infer<typeof venueAvailabilityResponseSchema>;

export const onlineBookingRequestSchema = z.object({
  areaId: z.string().uuid(),
  startsAt: isoDateTimeSchema,
  // Optional for older installed clients; new confirmation screens require them.
  expectedPriceAfn: z.number().int().min(0).max(1_000_000).optional(),
  expectedEndsAt: isoDateTimeSchema.optional(),
  idempotencyKey: z.string().trim().min(8).max(80),
  note: z.string().trim().max(500).optional().or(z.literal("")),
});
export type OnlineBookingRequest = z.infer<typeof onlineBookingRequestSchema>;

export const ownerSeriesDirectoryQuerySchema=z.object({
  scope:z.enum(["UPCOMING","HISTORY","ALL","PENDING"]).default("UPCOMING"),
  page:z.coerce.number().int().min(1).max(1000).default(1),
  pageSize:z.coerce.number().int().min(1).max(30).default(15),
  q:z.string().trim().max(100).default(""),
});
export type OwnerSeriesDirectoryQuery=z.infer<typeof ownerSeriesDirectoryQuerySchema>;
export const seriesOccurrenceActionSchema=z.object({
  action:z.enum(["APPROVE","CANCEL"]),
  occurrences:z.array(z.object({id:z.string().uuid(),expectedStatus:z.enum(["PENDING","CONFIRMED"])}).strict()).min(1).max(30),
  reason:z.string().trim().max(240).optional(),
}).strict().superRefine((input,ctx)=>{
  if(new Set(input.occurrences.map(row=>row.id)).size!==input.occurrences.length)
    ctx.addIssue({code:"custom",path:["occurrences"],message:"Duplicate occurrence."});
  if(input.action==="APPROVE"&&input.occurrences.some(row=>row.expectedStatus!=="PENDING"))
    ctx.addIssue({code:"custom",path:["occurrences"],message:"Only pending occurrences can be approved."});
});
export type SeriesOccurrenceAction=z.infer<typeof seriesOccurrenceActionSchema>;
export type OwnerSeriesSummary={
  id:string;customerName:string;frequency:"DAILY"|"WEEKLY";endDate:string;
  firstStartsAt:string;lastStartsAt:string;nextStartsAt:string|null;
  total:number;pending:number;confirmed:number;cancelled:number;future:number;futurePending:number;
  nonCancelledValueAfn:number;
};
export type OwnerSeriesDirectoryResponse={series:OwnerSeriesSummary[];page:number;pageSize:number;hasMore:boolean;generatedAt:string};

export const recurringBookingPlanSchema=z.object({
  areaId:z.string().uuid(),startsAt:isoDateTimeSchema,
  frequency:z.enum(["DAILY","WEEKLY"]),endDate:dateOnlySchema,
}).strict();
export type RecurringBookingPlan=z.infer<typeof recurringBookingPlanSchema>;
export const recurringBookingQuoteSchema=z.object({
  startsAt:isoDateTimeSchema,endsAt:isoDateTimeSchema,priceAfn:z.number().int().min(0).max(1_000_000),
}).strict();
export const recurringBookingCreateSchema=recurringBookingPlanSchema.extend({
  quotes:z.array(recurringBookingQuoteSchema).min(2).max(30),
  expectedBookingMode:z.enum(["INSTANT","APPROVAL"]).optional(),
  idempotencyKey:z.string().trim().min(8).max(80),note:z.string().trim().max(500).optional(),
}).strict();
export type RecurringBookingCreate=z.infer<typeof recurringBookingCreateSchema>;
export type RecurringBookingPreview={
  venueId:string;venueName:string;timeZone:string;frequency:"DAILY"|"WEEKLY";
  bookingMode:"INSTANT"|"APPROVAL";canBook:boolean;totalAfn:number|null;
  occurrences:Array<{date:string;startsAt:string;endsAt:string|null;priceAfn:number|null;available:boolean}>;
};

export const manualBookingRequestSchema = z.object({
  areaId: z.string().uuid(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  customerName: z.string().trim().min(2).max(120),
  customerPhone: phoneInputSchema.optional().or(z.literal("")),
  priceAfn: z.number().int().min(0).max(1_000_000).optional(),
  note: z.string().trim().max(500).optional().or(z.literal("")),
}).superRefine((value, ctx) => {
  if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End time must be after start time." });
  }
});
export type ManualBookingRequest = z.infer<typeof manualBookingRequestSchema>;

export const venueBlockRequestSchema = z.object({
  areaId: z.string().uuid(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  reason: z.string().trim().max(240).optional().or(z.literal("")),
}).superRefine((value, ctx) => {
  if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End time must be after start time." });
  }
});
export type VenueBlockRequest = z.infer<typeof venueBlockRequestSchema>;

export const bookingCancelRequestSchema = z.object({
  reason: z.string().trim().max(240).optional().or(z.literal("")),
});
export type BookingCancelRequest = z.infer<typeof bookingCancelRequestSchema>;

export const bookingDtoSchema = z.object({
  id: z.string().uuid(),
  seriesId:z.string().uuid().nullable().optional(),
  venueId: z.string().uuid(),
  venueName: z.string(),
  areaId: z.string().uuid(),
  areaName: z.string(),
  playerUserId: z.string().uuid().nullable(),
  source: bookingSourceSchema,
  status: bookingStatusSchema,
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  priceAfn: z.number().int().min(0),
  currency: z.literal("AFN"),
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable(),
  note: z.string().nullable(),
  cancellationPolicySnapshot: z.string(),
  cancelledAt: isoDateTimeSchema.nullable(),
  cancellationReason: z.string().nullable(),
});
export type BookingDto = z.infer<typeof bookingDtoSchema>;

/** An authenticated owner's paged venue booking directory. All filters run
 * on the server before pagination; never fetch all customer records to search. */
export const ownerBookingListQuerySchema=z.object({
  scope:z.enum(["UPCOMING","ALL","ACTIVE","HISTORY"]).default("UPCOMING"),
  status:bookingStatusSchema.optional(),
  source:bookingSourceSchema.optional(),
  q:z.string().trim().max(100).default(""),
  from:dateOnlySchema.optional(),
  to:dateOnlySchema.optional(),
  page:z.coerce.number().int().min(1).max(500).default(1),
  pageSize:z.coerce.number().int().min(5).max(50).default(20),
}).refine(input=>!input.from||!input.to||input.from<=input.to,{
  message:"From date must not exceed to date",path:["to"],
});
export type OwnerBookingListQuery=z.infer<typeof ownerBookingListQuerySchema>;
export const ownerBookingListResponseSchema=z.object({
  bookings:z.array(bookingDtoSchema),
  page:z.number().int().min(1),
  pageSize:z.number().int().min(5).max(50),
  total:z.number().int().min(0),
  hasMore:z.boolean(),
  generatedAt:isoDateTimeSchema,
});
export type OwnerBookingListResponse=z.infer<typeof ownerBookingListResponseSchema>;


export const venueBlockDtoSchema = z.object({
  id: z.string().uuid(),
  venueId: z.string().uuid(),
  areaId: z.string().uuid(),
  areaName: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  reason: z.string().nullable(),
});
export type VenueBlockDto = z.infer<typeof venueBlockDtoSchema>;

export const ownerScheduleResponseSchema = z.object({
  date: dateOnlySchema,
  generatedAt: isoDateTimeSchema,
  bookings: z.array(bookingDtoSchema),
  blocks: z.array(venueBlockDtoSchema),
});
export type OwnerScheduleResponse = z.infer<typeof ownerScheduleResponseSchema>;


export const venueTimetableStatusSchema = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);
export type VenueTimetableStatus = z.infer<typeof venueTimetableStatusSchema>;

export const venueTimetablePeriodInputSchema = z.object({
  areaId: z.string().uuid().nullable(),
  dayOfWeek: z.number().int().min(0).max(6),
  startsAt: hhmmSchema,
  endsAt: hhmmSchema,
  priceAfn: z.number().int().min(0).max(1_000_000),
}).superRefine((value, ctx) => {
  if (value.startsAt >= value.endsAt) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End time must be after start time." });
  }
});
export type VenueTimetablePeriodInput = z.infer<typeof venueTimetablePeriodInputSchema>;

const timetablePeriodsSchema = z.array(venueTimetablePeriodInputSchema).min(1).max(300).superRefine((periods, ctx) => {
  const groups = new Map<string, Array<{ startsAt: string; endsAt: string }>>();
  for (const period of periods) {
    const key = `${period.areaId ?? "ALL"}:${period.dayOfWeek}`;
    const group = groups.get(key) ?? [];
    group.push({ startsAt: period.startsAt, endsAt: period.endsAt });
    groups.set(key, group);
  }
  for (const [key, group] of groups) {
    const sorted = [...group].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index]!.startsAt < sorted[index - 1]!.endsAt) {
        ctx.addIssue({ code: "custom", message: `Timetable periods overlap for ${key}.` });
      }
    }
  }
});

export const venueTimetableDraftRequestSchema = z.object({
  name: z.string().trim().min(2).max(120).default("Weekly timetable"),
  effectiveFrom: dateOnlySchema,
  effectiveUntil: dateOnlySchema.nullable().default(null),
  defaultSlotDurationMinutes: z.number().int().min(30).max(240).default(90),
  bufferMinutes: z.number().int().min(0).max(60).default(0),
  periods: timetablePeriodsSchema,
}).superRefine((value, ctx) => {
  if (value.effectiveUntil && value.effectiveUntil < value.effectiveFrom) {
    ctx.addIssue({ code: "custom", path: ["effectiveUntil"], message: "End date must be on or after the start date." });
  }
});
export type VenueTimetableDraftRequest = z.infer<typeof venueTimetableDraftRequestSchema>;

export const venueTimetableDtoSchema = venueTimetableDraftRequestSchema.safeExtend({
  id: z.string().uuid(),
  venueId: z.string().uuid(),
  status: venueTimetableStatusSchema,
  publishedAt: isoDateTimeSchema.nullable(),
  archivedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type VenueTimetableDto = z.infer<typeof venueTimetableDtoSchema>;

export const venueTimetableExceptionPeriodSchema = z.object({
  startsAt: hhmmSchema,
  endsAt: hhmmSchema,
  priceAfn: z.number().int().min(0).max(1_000_000).nullable().default(null),
}).superRefine((value, ctx) => {
  if (value.startsAt >= value.endsAt) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End time must be after start time." });
  }
});
export type VenueTimetableExceptionPeriod = z.infer<typeof venueTimetableExceptionPeriodSchema>;

export const venueTimetableExceptionRequestSchema = z.object({
  areaId: z.string().uuid().nullable(),
  date: dateOnlySchema,
  isClosed: z.boolean(),
  periods: z.array(venueTimetableExceptionPeriodSchema).max(12).default([]),
  note: z.string().trim().max(240).optional().or(z.literal("")),
}).superRefine((value, ctx) => {
  if (!value.isClosed && value.periods.length === 0) {
    ctx.addIssue({ code: "custom", path: ["periods"], message: "Special hours require at least one time period." });
  }
  const sorted = [...value.periods].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index]!.startsAt < sorted[index - 1]!.endsAt) {
      ctx.addIssue({ code: "custom", path: ["periods"], message: "Special-hour periods cannot overlap." });
    }
  }
});
export type VenueTimetableExceptionRequest = z.infer<typeof venueTimetableExceptionRequestSchema>;

export const venueTimetableExceptionDtoSchema = z.object({
  id: z.string().uuid(),
  venueId: z.string().uuid(),
  areaId: z.string().uuid().nullable(),
  date: dateOnlySchema,
  isClosed: z.boolean(),
  periods: z.array(venueTimetableExceptionPeriodSchema).max(12),
  note: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type VenueTimetableExceptionDto = z.infer<typeof venueTimetableExceptionDtoSchema>;

export const timetableConflictTypeSchema = z.enum(["BOOKING", "BLOCK", "COMPETITION_MATCH"]);
export const venueTimetableConflictSchema = z.object({
  type: timetableConflictTypeSchema,
  areaId: z.string().uuid(),
  areaName: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  title: z.string(),
});
export type VenueTimetableConflict = z.infer<typeof venueTimetableConflictSchema>;

export const venueTimetableListResponseSchema = z.object({
  current: venueTimetableDtoSchema.nullable(),
  drafts: z.array(venueTimetableDtoSchema),
  future: z.array(venueTimetableDtoSchema),
  archived: z.array(venueTimetableDtoSchema),
  exceptions: z.array(venueTimetableExceptionDtoSchema),
});
export type VenueTimetableListResponse = z.infer<typeof venueTimetableListResponseSchema>;

export const venueTimetablePublishResponseSchema = z.object({
  timetable: venueTimetableDtoSchema,
  conflicts: z.array(venueTimetableConflictSchema),
});
export type VenueTimetablePublishResponse = z.infer<typeof venueTimetablePublishResponseSchema>;

export const venueCalendarEventTypeSchema = z.enum([
  "AVAILABLE",
  "ONLINE_BOOKING",
  "MANUAL_BOOKING",
  "COMPETITION",
  "BLOCKED",
  "PROMOTION",
  "CLOSED",
]);
export type VenueCalendarEventType = z.infer<typeof venueCalendarEventTypeSchema>;

export const venueCalendarEventSchema = z.object({
  id: z.string(),
  type: venueCalendarEventTypeSchema,
  areaId: z.string().uuid().nullable(),
  areaName: z.string(),
  startsAt: isoDateTimeSchema.nullable(),
  endsAt: isoDateTimeSchema.nullable(),
  title: z.string(),
  priceAfn: z.number().int().min(0).nullable(),
  bookingStatus: bookingStatusSchema.nullable().optional(),
});
export type VenueCalendarEvent = z.infer<typeof venueCalendarEventSchema>;

export const venueCalendarDaySchema = z.object({
  date: dateOnlySchema,
  availableCount: z.number().int().min(0),
  bookedCount: z.number().int().min(0),
  manualCount: z.number().int().min(0),
  competitionCount: z.number().int().min(0),
  blockedCount: z.number().int().min(0),
  promotionCount: z.number().int().min(0),
  revenueAfn: z.number().int().min(0),
  closed: z.boolean(),
  events: z.array(venueCalendarEventSchema),
});
export type VenueCalendarDay = z.infer<typeof venueCalendarDaySchema>;

export const venueTimetableCalendarResponseSchema = z.object({
  from: dateOnlySchema,
  to: dateOnlySchema,
  generatedAt: isoDateTimeSchema,
  areaId: z.string().uuid().nullable(),
  days: z.array(venueCalendarDaySchema),
});
export type VenueTimetableCalendarResponse = z.infer<typeof venueTimetableCalendarResponseSchema>;


export const promotionStatusSchema = z.enum(["ACTIVE", "CLOSED", "EXPIRED"]);
export type PromotionStatus = z.infer<typeof promotionStatusSchema>;

export const promotionCreateRequestSchema = z.object({
  areaId: z.string().uuid(),
  startsAt: isoDateTimeSchema,
  discountedPriceAfn: z.number().int().min(0).max(1_000_000),
  expectedOriginalPriceAfn:z.number().int().min(0).max(1_000_000).optional(),
  expectedEndsAt:isoDateTimeSchema.optional(),
  title: z.string().trim().min(2).max(120),
  note: z.string().trim().max(500).optional().or(z.literal("")),
  notifyFollowers: z.boolean().default(true),
});
export type PromotionCreateRequest = z.infer<typeof promotionCreateRequestSchema>;
export type OwnerMarketingSummary={
  venueId:string;generatedAt:string;followers:number;
  posts:number;publishedPosts:number;pendingActions:number;
  likes:number;comments:number;
  promotions:number;activePromotions:number;bookedClosures:number;expiredPromotions:number;
  otherClosedPromotions:number;
};

export const promotionDtoSchema = z.object({
  id: z.string().uuid(),
  venueId: z.string().uuid(),
  venueName: z.string(),
  areaId: z.string().uuid(),
  areaName: z.string(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  originalPriceAfn: z.number().int().min(0),
  discountedPriceAfn: z.number().int().min(0),
  discountPercent: z.number().int().min(0).max(100),
  currency: z.literal("AFN"),
  status: promotionStatusSchema,
  title: z.string(),
  note: z.string().nullable(),
  notifyFollowers: z.boolean(),
  createdAt: isoDateTimeSchema,
  closedAt: isoDateTimeSchema.nullable(),
  closeReason: z.string().nullable(),
});
export type PromotionDto = z.infer<typeof promotionDtoSchema>;

export const postStatusSchema = z.enum(["PUBLISHED", "UNPUBLISHED"]);
export type PostStatus = z.infer<typeof postStatusSchema>;

export const postCtaTypeSchema = z.enum(["NONE", "VENUE", "PROMOTION", "COMPETITION"]);
export type PostCtaType = z.infer<typeof postCtaTypeSchema>;

const httpsImageUrlSchema = z.string().url().refine((value) => value.startsWith("https://"), "Image URL must use HTTPS.");
export const mediaImageRefSchema = z.union([
  httpsImageUrlSchema,
  z.string().regex(/^\/api\/v1\/media-assets\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{32,64}$/),
]);
export const venueMediaAssetPurposeSchema = z.enum(["POST","PROFILE","COVER"]);
export type VenueMediaAssetPurpose = z.infer<typeof venueMediaAssetPurposeSchema>;

export const venueMediaAssetDtoSchema = z.object({
  id: z.string().uuid(),
  purpose: venueMediaAssetPurposeSchema,
  imageUrl: mediaImageRefSchema,
  mimeType: z.string(),
  byteSize: z.number().int().positive(),
  createdAt: isoDateTimeSchema,
});
export type VenueMediaAssetDto = z.infer<typeof venueMediaAssetDtoSchema>;

export const venueMediaPageUpdateRequestSchema = z.object({
  pageProfileImageUrl: mediaImageRefSchema.nullable().optional(),
  pageCoverImageUrl: mediaImageRefSchema.nullable().optional(),
  pageBio: z.string().trim().max(500).nullable().optional(),
});
export type VenueMediaPageUpdateRequest = z.infer<typeof venueMediaPageUpdateRequestSchema>;

export const venueMediaPageDtoSchema = z.object({
  venueId: z.string().uuid(),
  name: z.string(),
  city: z.string(),
  province: z.string(),
  pageProfileImageUrl: z.string().nullable(),
  pageCoverImageUrl: z.string().nullable(),
  pageBio: z.string().nullable(),
  followerCount: z.number().int().min(0),
  postCount: z.number().int().min(0),
});
export type VenueMediaPageDto = z.infer<typeof venueMediaPageDtoSchema>;

export const venuePostTypeSchema = z.enum(["GENERAL","ANNOUNCEMENT","PROMOTION","COMPETITION","RESULT"]);
export type VenuePostType = z.infer<typeof venuePostTypeSchema>;

export const venuePostVisibilitySchema = z.enum(["PUBLIC","FOLLOWERS","PRIVATE"]);
export type VenuePostVisibility = z.infer<typeof venuePostVisibilitySchema>;

export const venuePostScheduledActionSchema = z.enum(["PUBLISH","UNPUBLISH","MAKE_PUBLIC","MAKE_FOLLOWERS","MAKE_PRIVATE","DELETE"]);
export type VenuePostScheduledAction = z.infer<typeof venuePostScheduledActionSchema>;

export const venuePostScheduleRequestSchema = z.object({
  action: venuePostScheduledActionSchema,
  executeAt: isoDateTimeSchema,
});
export type VenuePostScheduleRequest = z.infer<typeof venuePostScheduleRequestSchema>;

export const venuePostScheduleDtoSchema = venuePostScheduleRequestSchema.extend({
  id: z.string().uuid(),
  postId: z.string().uuid(),
  executedAt: isoDateTimeSchema.nullable(),
  cancelledAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});
export type VenuePostScheduleDto = z.infer<typeof venuePostScheduleDtoSchema>;

export const venuePostCreateRequestSchema = z.object({
  body: z.string().trim().min(1).max(2_000),
  imageUrl: mediaImageRefSchema.optional().or(z.literal("")),
  ctaType: postCtaTypeSchema.default("NONE"),
  ctaTargetId: z.string().uuid().nullable().optional(),
  postType: venuePostTypeSchema.default("GENERAL"),
  visibility: venuePostVisibilitySchema.default("PUBLIC"),
  publishMode: z.enum(["NOW","DRAFT","SCHEDULED"]).default("NOW"),
  publishAt: isoDateTimeSchema.nullable().optional(),
  notifyFollowers: z.boolean().default(false),
  schedules: z.array(venuePostScheduleRequestSchema).max(8).default([]),
}).superRefine((value, ctx) => {
  if (value.ctaType === "NONE" && value.ctaTargetId) {
    ctx.addIssue({ code: "custom", path: ["ctaTargetId"], message: "A NONE CTA cannot have a target." });
  }
  if (value.ctaType !== "NONE" && value.ctaType !== "VENUE" && !value.ctaTargetId) {
    ctx.addIssue({ code: "custom", path: ["ctaTargetId"], message: "This CTA requires a target." });
  }
  if (value.publishMode === "SCHEDULED" && !value.publishAt) {
    ctx.addIssue({ code: "custom", path: ["publishAt"], message: "Scheduled posts require a publish time." });
  }
  if (value.publishMode !== "SCHEDULED" && value.publishAt) {
    ctx.addIssue({ code: "custom", path: ["publishAt"], message: "Publish time is only used for scheduled posts." });
  }
});
export type VenuePostCreateRequest = z.infer<typeof venuePostCreateRequestSchema>;

export const venuePostUpdateRequestSchema = z.object({
  body: z.string().trim().min(1).max(2_000).optional(),
  imageUrl: mediaImageRefSchema.optional().or(z.literal("")),
  ctaType: postCtaTypeSchema.optional(),
  ctaTargetId: z.string().uuid().nullable().optional(),
  postType: venuePostTypeSchema.optional(),
  visibility: venuePostVisibilitySchema.optional(),
  notifyFollowers: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (value.ctaType === "NONE" && value.ctaTargetId) {
    ctx.addIssue({ code: "custom", path: ["ctaTargetId"], message: "A NONE CTA cannot have a target." });
  }
});
export type VenuePostUpdateRequest = z.infer<typeof venuePostUpdateRequestSchema>;

export const venuePostDtoSchema = z.object({
  id: z.string().uuid(),
  venueId: z.string().uuid(),
  venueName: z.string(),
  socialPostId: z.string().uuid().nullable(),
  body: z.string(),
  imageUrl: z.string().nullable(),
  ctaType: postCtaTypeSchema,
  ctaTargetId: z.string().uuid().nullable(),
  postType: venuePostTypeSchema,
  visibility: venuePostVisibilitySchema,
  notifyFollowers: z.boolean(),
  status: postStatusSchema,
  publishedAt: isoDateTimeSchema,
  unpublishedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  schedules: z.array(venuePostScheduleDtoSchema),
});
export type VenuePostDto = z.infer<typeof venuePostDtoSchema>;
/** Venue Media browsing: never expose draft, private or non-follower posts. */
export const venueMediaBrowseQuerySchema=z.object({
  kind:z.enum(["posts","photos","videos"]).default("posts"),
  postType:venuePostTypeSchema.optional(),
  sort:z.enum(["newest","oldest"]).default("newest"),
  page:z.coerce.number().int().min(1).max(500).default(1),
  limit:z.coerce.number().int().min(1).max(30).default(12),
});
export type VenueMediaBrowseQuery=z.infer<typeof venueMediaBrowseQuerySchema>;
export const venueMediaBrowseResponseSchema=z.object({
  venueId:z.string().uuid(),
  posts:z.array(venuePostDtoSchema),
  total:z.number().int().nonnegative(),
  page:z.number().int().positive(),
  limit:z.number().int().positive(),
  hasMore:z.boolean(),
  generatedAt:isoDateTimeSchema,
});
export type VenueMediaBrowseResponse=z.infer<typeof venueMediaBrowseResponseSchema>;

export const followStateDtoSchema = z.object({
  venueId: z.string().uuid(),
  following: z.boolean(),
  followerCount: z.number().int().min(0),
});
export type FollowStateDto = z.infer<typeof followStateDtoSchema>;

export const followedVenueDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  city: z.string(),
  province: z.string(),
});
export type FollowedVenueDto = z.infer<typeof followedVenueDtoSchema>;

export const followedVenuesResponseSchema = z.object({
  venues: z.array(followedVenueDtoSchema),
  generatedAt: isoDateTimeSchema,
});
export type FollowedVenuesResponse = z.infer<typeof followedVenuesResponseSchema>;

export const mostFollowedVenueDtoSchema=followedVenueDtoSchema.extend({
  followerCount:z.number().int().nonnegative(),
  onlineBookingEnabled:z.boolean(),
});
export type MostFollowedVenueDto=z.infer<typeof mostFollowedVenueDtoSchema>;
export const mostFollowedVenuesResponseSchema=z.object({
  venues:z.array(mostFollowedVenueDtoSchema).max(15),generatedAt:isoDateTimeSchema,
});
export type MostFollowedVenuesResponse=z.infer<typeof mostFollowedVenuesResponseSchema>;

export const nearbyVenueDtoSchema=followedVenueDtoSchema.extend({
  latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),
  distanceKm:z.number().nonnegative(),onlineBookingEnabled:z.boolean(),
});
export type NearbyVenueDto=z.infer<typeof nearbyVenueDtoSchema>;
export const nearbyVenuesResponseSchema=z.object({
  venues:z.array(nearbyVenueDtoSchema).max(10),generatedAt:isoDateTimeSchema,
});
export type NearbyVenuesResponse=z.infer<typeof nearbyVenuesResponseSchema>;

export const socialEntityTypeSchema = z.enum(["VENUE", "TEAM", "COMPETITION", "USER"]);
export type SocialEntityType = z.infer<typeof socialEntityTypeSchema>;

export const socialFollowStateDtoSchema = z.object({
  entityType: socialEntityTypeSchema,
  entityId: z.string().uuid(),
  following: z.boolean(),
  followerCount: z.number().int().min(0),
});
export type SocialFollowStateDto = z.infer<typeof socialFollowStateDtoSchema>;

export const socialDirectoryDiscoveryResponseSchema=z.object({
  entityType:z.enum(["TEAM","COMPETITION"]),
  followedIds:z.array(z.string().uuid()),
  counts:z.array(z.object({id:z.string().uuid(),count:z.number().int().nonnegative()})),
});
export type SocialDirectoryDiscoveryResponse=z.infer<typeof socialDirectoryDiscoveryResponseSchema>;

export const socialUserPostCreateRequestSchema = z.object({
  body: z.string().trim().max(3000).default(""),
  imageUrl: z.string().trim().max(250).nullable().optional(),
}).refine(input => Boolean(input.body || input.imageUrl), {
  message: "Post text or an image is required.",
});
export type SocialUserPostCreateRequest = z.infer<typeof socialUserPostCreateRequestSchema>;

export const socialPostCommentCreateRequestSchema = z.object({
  body: z.string().trim().min(1).max(1_000),
});
export type SocialPostCommentCreateRequest = z.infer<typeof socialPostCommentCreateRequestSchema>;

export const socialPostCommentUpdateRequestSchema = z.object({
  body: z.string().trim().min(1).max(1_000),
});
export type SocialPostCommentUpdateRequest = z.infer<typeof socialPostCommentUpdateRequestSchema>;

export const socialPostCommentDtoSchema = z.object({
  id: z.string().uuid(),
  postId: z.string().uuid(),
  userId: z.string().uuid(),
  displayName: z.string(),
  profileImageUrl: z.string().nullable(),
  body: z.string(),
  createdAt: isoDateTimeSchema,
  editedAt: isoDateTimeSchema.nullable(),
  likedByMe: z.boolean(),
  likeCount: z.number().int().min(0),
  canManage: z.boolean(),
});
export type SocialPostCommentDto = z.infer<typeof socialPostCommentDtoSchema>;

export const socialFeedPostDtoSchema = z.object({
  id: z.string().uuid(),
  authorType: socialEntityTypeSchema,
  authorId: z.string().uuid(),
  authorName: z.string(),
  authorImageUrl: z.string().nullable(),
  body: z.string(),
  imageUrl: z.string().nullable(),
  postType: venuePostTypeSchema.default("GENERAL"),
  publishedAt: isoDateTimeSchema,
  deepLink: z.string(),
  likedByMe: z.boolean(),
  likeCount: z.number().int().min(0),
  commentCount: z.number().int().min(0),
});
export type SocialFeedPostDto = z.infer<typeof socialFeedPostDtoSchema>;

export const socialFeedResponseSchema = z.object({
  generatedAt: isoDateTimeSchema,
  items: z.array(socialFeedPostDtoSchema),
});
export type SocialFeedResponse = z.infer<typeof socialFeedResponseSchema>;

export const feedItemDtoSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("PROMOTION"),
    id: z.string().uuid(),
    venueId: z.string().uuid(),
    venueName: z.string(),
    createdAt: isoDateTimeSchema,
    deepLink: z.string(),
    promotion: promotionDtoSchema,
  }),
  z.object({
    type: z.literal("POST"),
    id: z.string().uuid(),
    venueId: z.string().uuid(),
    venueName: z.string(),
    createdAt: isoDateTimeSchema,
    deepLink: z.string(),
    post: venuePostDtoSchema,
  }),
]);
export type FeedItemDto = z.infer<typeof feedItemDtoSchema>;

export const feedResponseSchema = z.object({
  generatedAt: isoDateTimeSchema,
  items: z.array(feedItemDtoSchema),
});
export type FeedResponse = z.infer<typeof feedResponseSchema>;

export const playerPositionSchema = z.enum(["UNSPECIFIED", "GOALKEEPER", "FIXO", "ALA", "PIVO", "UNIVERSAL"]);
export type PlayerPosition = z.infer<typeof playerPositionSchema>;

export const profileVisibilitySchema = z.enum(["PUBLIC", "PRIVATE"]);
export type ProfileVisibility = z.infer<typeof profileVisibilitySchema>;

export const teamPrivacySchema = z.enum(["PUBLIC", "PRIVATE"]);
export type TeamPrivacy = z.infer<typeof teamPrivacySchema>;

export const teamStatusSchema = z.enum(["ACTIVE", "ARCHIVED"]);
export type TeamStatus = z.infer<typeof teamStatusSchema>;

export const teamMemberRoleSchema = z.enum(["MANAGER", "CAPTAIN", "PLAYER"]);
export type TeamMemberRole = z.infer<typeof teamMemberRoleSchema>;

export const teamMembershipStatusSchema = z.enum(["ACTIVE", "REMOVED"]);
export type TeamMembershipStatus = z.infer<typeof teamMembershipStatusSchema>;

export const teamInvitationStatusSchema = z.enum(["PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"]);
export type TeamInvitationStatus = z.infer<typeof teamInvitationStatusSchema>;

export const teamJoinRequestStatusSchema = z.enum(["PENDING", "ACCEPTED", "REJECTED", "CANCELLED"]);
export type TeamJoinRequestStatus = z.infer<typeof teamJoinRequestStatusSchema>;

export const playerProfileUpdateRequestSchema = z.object({
  publicDisplayName: z.string().trim().min(2).max(80).optional(),
  imageUrl: mediaImageRefSchema.optional().or(z.literal("")),
  position: playerPositionSchema.optional(),
  visibility: profileVisibilitySchema.optional(),
});
export type PlayerProfileUpdateRequest = z.infer<typeof playerProfileUpdateRequestSchema>;

export const playerTeamSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  logoUrl: z.string().nullable(),
  city: z.string(),
  role: teamMemberRoleSchema,
});
export type PlayerTeamSummaryDto = z.infer<typeof playerTeamSummaryDtoSchema>;

export const publicPlayerCareerRecordSchema=z.object({
 matchId:z.string().uuid(),teamId:z.string().uuid(),teamName:z.string(),competitionId:z.string().uuid(),competitionName:z.string(),
 recordedAt:isoDateTimeSchema,startsAt:isoDateTimeSchema.nullable(),goals:z.number().int().nonnegative(),assists:z.number().int().nonnegative(),
 yellowCards:z.number().int().nonnegative(),redCards:z.number().int().nonnegative(),cleanSheet:z.boolean(),playerOfMatch:z.boolean(),
 homeScore:z.number().int().nullable(),awayScore:z.number().int().nullable(),result:z.enum(["WIN","DRAW","LOSS","UNKNOWN"]),opponentName:z.string().nullable(),teamScore:z.number().int().nullable(),opponentScore:z.number().int().nullable(),
});
export const publicPlayerCareerSchema=z.object({
 detailsShared:z.boolean(),biography:z.string().nullable(),preferredFoot:z.enum(["LEFT","RIGHT","BOTH"]).nullable(),secondaryPosition:playerPositionSchema.nullable(),
 records:z.array(publicPlayerCareerRecordSchema),recordLimitReached:z.boolean(),
 memberships:z.array(z.object({id:z.string().uuid(),name:z.string(),logoUrl:z.string().nullable(),city:z.string(),role:teamMemberRoleSchema,shirtNumber:z.number().int().nullable(),joinedAt:isoDateTimeSchema,leftAt:isoDateTimeSchema.nullable(),current:z.boolean()})),
 achievements:z.array(z.object({id:z.string(),kind:z.enum(["CHAMPION","PLAYER_OF_MATCH"]),label:z.string(),competitionId:z.string().uuid().nullable(),competitionName:z.string().nullable(),teamId:z.string().uuid().nullable(),teamName:z.string().nullable(),matchId:z.string().uuid().nullable(),achievedAt:isoDateTimeSchema,verified:z.literal(true)})),
});
export type PublicPlayerCareerDto=z.infer<typeof publicPlayerCareerSchema>;
export type PublicPlayerCareerRecord=z.infer<typeof publicPlayerCareerRecordSchema>;
export const publicPlayerProfileDtoSchema = z.object({
  userId: z.string().uuid(),
  publicDisplayName: z.string(),
  imageUrl: z.string().nullable(),
  position: playerPositionSchema,
  teams: z.array(playerTeamSummaryDtoSchema),
  career:publicPlayerCareerSchema.optional(),
});
export type PublicPlayerProfileDto = z.infer<typeof publicPlayerProfileDtoSchema>;

export const ownPlayerProfileDtoSchema = publicPlayerProfileDtoSchema.extend({
  visibility: profileVisibilitySchema,
});
export type OwnPlayerProfileDto = z.infer<typeof ownPlayerProfileDtoSchema>;

export const teamCreateRequestSchema = z.object({
  name: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(80),
  logoUrl: httpsImageUrlSchema.optional().or(z.literal("")),
  privacy: teamPrivacySchema.default("PUBLIC"),
});
export type TeamCreateRequest = z.infer<typeof teamCreateRequestSchema>;

export const teamUpdateRequestSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  logoUrl: httpsImageUrlSchema.optional().or(z.literal("")),
  privacy: teamPrivacySchema.optional(),
});
export type TeamUpdateRequest = z.infer<typeof teamUpdateRequestSchema>;

export const manualTeamCreateRequestSchema = z.object({
  name: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(80),
});
export type ManualTeamCreateRequest = z.infer<typeof manualTeamCreateRequestSchema>;
export const manualTeamUpdateRequestSchema = manualTeamCreateRequestSchema.partial().refine(
  value => value.name !== undefined || value.city !== undefined,
  { message: "At least one field is required." },
);
export type ManualTeamUpdateRequest = z.infer<typeof manualTeamUpdateRequestSchema>;
export const manualTeamClaimRequestSchema = z.object({
  username: usernameSchema,
  phone: phoneInputSchema,
});
export type ManualTeamClaimRequest = z.infer<typeof manualTeamClaimRequestSchema>;
export const manualTeamDtoSchema = z.object({
  id: z.string().uuid(), name: z.string(), city: z.string(),
  createdAt: isoDateTimeSchema,
});
export type ManualTeamDto = z.infer<typeof manualTeamDtoSchema>;
export const adminManualTeamDtoSchema = manualTeamDtoSchema.extend({
  venueId: z.string().uuid(), venueName: z.string(),
});
export type AdminManualTeamDto = z.infer<typeof adminManualTeamDtoSchema>;

export const teamMemberDtoSchema = z.object({
  userId: z.string().uuid(),
  publicDisplayName: z.string(),
  imageUrl: z.string().nullable(),
  position: playerPositionSchema,
  role: teamMemberRoleSchema,
  shirtNumber: z.number().int().min(1).max(99).nullable(),
  joinedAt: isoDateTimeSchema,
});
export type TeamMemberDto = z.infer<typeof teamMemberDtoSchema>;

export const teamDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  logoUrl: z.string().nullable(),
  city: z.string(),
  status: teamStatusSchema,
  privacy: teamPrivacySchema,
  managerUserId: z.string().uuid(),
  captainUserId: z.string().uuid().nullable(),
  rosterCount: z.number().int().min(0),
  members: z.array(teamMemberDtoSchema),
  createdAt: isoDateTimeSchema,
});
export type TeamDto = z.infer<typeof teamDtoSchema>;

export const teamListItemDtoSchema = teamDtoSchema.omit({ members: true });
export type TeamListItemDto = z.infer<typeof teamListItemDtoSchema>;

export const teamDirectoryItemDtoSchema = teamListItemDtoSchema.extend({
  myMembershipRole: teamMemberRoleSchema.nullable(),
  joinRequestStatus: teamJoinRequestStatusSchema.nullable(),
  /** Team-manager-controlled join policy, for accurate directory actions. */
  allowJoinRequests:z.boolean(),
});
export type TeamDirectoryItemDto = z.infer<typeof teamDirectoryItemDtoSchema>;

/** Paginated, authenticated discovery. City is the team's required city;
 * province/district are optional manager-maintained profile fields. */
export const teamDiscoverySortSchema=z.enum([
  "recommended","mostFollowed","mostMembers","newest","alphabetical",
]);
export const teamDiscoveryScopeSchema=z.enum(["all","popular","following","mine"]);
export const teamDiscoveryQuerySchema=z.object({
  q:z.string().trim().max(120).default(""),
  searchBy:z.literal("name").optional(),
  province:z.string().trim().max(80).default(""),
  city:z.string().trim().max(80).default(""),
  district:z.string().trim().max(80).default(""),
  sort:teamDiscoverySortSchema.default("recommended"),
  scope:teamDiscoveryScopeSchema.default("all"),
  page:z.coerce.number().int().min(1).max(500).default(1),
  limit:z.coerce.number().int().min(1).max(40).default(20),
});
export type TeamDiscoveryQuery=z.infer<typeof teamDiscoveryQuerySchema>;
export const teamDiscoveryItemSchema=teamDirectoryItemDtoSchema.extend({
  province:z.string().nullable(),district:z.string().nullable(),
  followerCount:z.number().int().nonnegative(),
});
export type TeamDiscoveryItem=z.infer<typeof teamDiscoveryItemSchema>;
export const teamDiscoveryResponseSchema=z.object({
  teams:z.array(teamDiscoveryItemSchema),
  total:z.number().int().nonnegative(),
  page:z.number().int().positive(),limit:z.number().int().positive(),
  hasMore:z.boolean(),
  facets:z.object({
    provinces:z.array(z.string()),cities:z.array(z.string()),districts:z.array(z.string()),
  }),
});
export type TeamDiscoveryResponse=z.infer<typeof teamDiscoveryResponseSchema>;


export const teamJoinRequestDtoSchema = z.object({
  id: z.string().uuid(),
  teamId: z.string().uuid(),
  teamName: z.string(),
  requesterUserId: z.string().uuid(),
  requesterDisplayName: z.string(),
  status: teamJoinRequestStatusSchema,
  createdAt: isoDateTimeSchema,
  respondedAt: isoDateTimeSchema.nullable(),
});
export type TeamJoinRequestDto = z.infer<typeof teamJoinRequestDtoSchema>;

export const teamInviteRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(320),
  role: z.enum(["CAPTAIN", "PLAYER"]).default("PLAYER"),
  shirtNumber: z.number().int().min(1).max(99).nullable().optional(),
});
export type TeamInviteRequest = z.infer<typeof teamInviteRequestSchema>;

export const teamInvitationDtoSchema = z.object({
  id: z.string().uuid(),
  teamId: z.string().uuid(),
  teamName: z.string(),
  invitedUserId: z.string().uuid(),
  invitedPublicDisplayName: z.string(),
  role: z.enum(["CAPTAIN", "PLAYER"]),
  shirtNumber: z.number().int().min(1).max(99).nullable(),
  status: teamInvitationStatusSchema,
  expiresAt: isoDateTimeSchema,
  createdAt: isoDateTimeSchema,
});
export type TeamInvitationDto = z.infer<typeof teamInvitationDtoSchema>;

export const teamMemberUpdateRequestSchema = z.object({
  shirtNumber: z.number().int().min(1).max(99).nullable().optional(),
});
export type TeamMemberUpdateRequest = z.infer<typeof teamMemberUpdateRequestSchema>;

export const teamCaptainRequestSchema = z.object({
  userId: z.string().uuid().nullable(),
});
export type TeamCaptainRequest = z.infer<typeof teamCaptainRequestSchema>;

export const teamManagerTransferRequestSchema = z.object({
  userId: z.string().uuid(),
});
export type TeamManagerTransferRequest = z.infer<typeof teamManagerTransferRequestSchema>;

export const competitionFormatSchema = z.enum(["LEAGUE", "KNOCKOUT", "GROUP_KNOCKOUT"]);
export type CompetitionFormat = z.infer<typeof competitionFormatSchema>;

export const competitionStatusSchema = z.enum(["DRAFT", "REGISTRATION_OPEN", "REGISTRATION_CLOSED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "ARCHIVED", "CANCELLED"]);
export type CompetitionStatus = z.infer<typeof competitionStatusSchema>;

export const competitionRegistrationStatusSchema = z.enum(["INVITED", "APPLIED", "PENDING", "ACCEPTED", "REJECTED", "WITHDRAWN"]);
export type CompetitionRegistrationStatus = z.infer<typeof competitionRegistrationStatusSchema>;

export const competitionFeeStatusSchema = z.enum(["UNPAID", "PENDING", "PAID", "WAIVED"]);
export type CompetitionFeeStatus = z.infer<typeof competitionFeeStatusSchema>;

export const competitionMatchStageSchema = z.enum(["LEAGUE", "GROUP", "KNOCKOUT"]);
export type CompetitionMatchStage = z.infer<typeof competitionMatchStageSchema>;

export const competitionMatchStatusSchema = z.enum(["UNSCHEDULED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "POSTPONED", "CANCELLED", "CORRECTED"]);
export type CompetitionMatchStatus = z.infer<typeof competitionMatchStatusSchema>;

export const competitionTieBreakSchema = z.enum(["POINTS", "GOAL_DIFFERENCE", "GOALS_FOR", "HEAD_TO_HEAD", "ADMIN"]);
export type CompetitionTieBreak = z.infer<typeof competitionTieBreakSchema>;

const competitionConfigSchema = z.object({
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(2_000).optional().or(z.literal("")),
  format: competitionFormatSchema,
  maxTeams: z.number().int().min(2).max(64),
  registrationFeeAfn: z.number().int().min(0).max(10_000_000).default(0),
  winPoints: z.number().int().min(0).max(20).default(3),
  drawPoints: z.number().int().min(0).max(20).default(1),
  lossPoints: z.number().int().min(0).max(20).default(0),
  tieBreakOrder: z.array(competitionTieBreakSchema).min(1).max(5).default(["POINTS", "GOAL_DIFFERENCE", "GOALS_FOR"]),
  groupCount: z.number().int().min(2).max(16).nullable().optional(),
  qualifiersPerGroup: z.number().int().min(1).max(8).nullable().optional(),
  registrationClosesAt: isoDateTimeSchema.nullable().optional(),
  matchDurationMinutes: z.number().int().min(20).max(180).default(60),
  startsAt: isoDateTimeSchema.nullable().optional(),
  endsAt: isoDateTimeSchema.nullable().optional(),
});

type CompetitionConfigRefinementInput = {
  startsAt?: string | null | undefined;
  endsAt?: string | null | undefined;
  format?: CompetitionFormat | undefined;
  groupCount?: number | null | undefined;
  qualifiersPerGroup?: number | null | undefined;
  registrationClosesAt?: string | null | undefined;
};

function validateCompetitionConfig(
  value: CompetitionConfigRefinementInput,
  ctx: z.RefinementCtx,
) {
  if (value.startsAt && value.endsAt && Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Competition end must be after start." });
  }
  if (value.registrationClosesAt && value.startsAt && Date.parse(value.registrationClosesAt) >= Date.parse(value.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["registrationClosesAt"], message: "Registration must close before the competition starts." });
  }
  if (value.format === "GROUP_KNOCKOUT") {
    if (!value.groupCount) ctx.addIssue({ code: "custom", path: ["groupCount"], message: "Group count is required." });
    if (!value.qualifiersPerGroup) ctx.addIssue({ code: "custom", path: ["qualifiersPerGroup"], message: "Qualifiers per group is required." });
  }
}

export const competitionCreateRequestSchema = competitionConfigSchema.superRefine(validateCompetitionConfig);
export type CompetitionCreateRequest = z.infer<typeof competitionCreateRequestSchema>;

/** Only permanent image assets uploaded to the host venue may be assigned as branding.
 * Null removes the custom image. Arbitrary external URLs are not accepted. */
export const competitionBrandImageRefSchema=z.string().regex(
  /^\/api\/v1\/media-assets\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{32,64}$/,
  "Upload an image through the organizer media picker.",
);
export const competitionUpdateRequestSchema = competitionConfigSchema.partial().extend({
  logoUrl:competitionBrandImageRefSchema.nullable().optional(),
  coverImageUrl:competitionBrandImageRefSchema.nullable().optional(),
}).superRefine(validateCompetitionConfig);
export type CompetitionUpdateRequest = z.infer<typeof competitionUpdateRequestSchema>;

/** Announced prizes, not a claim that a winner has already received one. */
export const competitionRewardSchema=z.object({
  category:z.enum(["TEAM","INDIVIDUAL"]),
  title:z.string().trim().min(2).max(90),
  prize:z.string().trim().min(2).max(240),
  description:z.string().trim().max(500).nullable(),
});
export type CompetitionRewardDto=z.infer<typeof competitionRewardSchema>;
export const competitionRewardsUpdateRequestSchema=z.object({
  rewards:z.array(competitionRewardSchema).max(30),
}).superRefine((input,ctx)=>{
  const used=new Set<string>();
  input.rewards.forEach((reward,index)=>{
    const key=`${reward.category}:${reward.title.toLocaleLowerCase()}`;
    if(used.has(key))ctx.addIssue({code:"custom",path:["rewards",index,"title"],
      message:"This reward title already exists in the same category."});
    used.add(key);
  });
});
export type CompetitionRewardsUpdateRequest=z.infer<typeof competitionRewardsUpdateRequestSchema>;

export const competitionStateRequestSchema = z.object({
  action: z.enum(["OPEN_REGISTRATION", "CLOSE_REGISTRATION", "PUBLISH", "UNPUBLISH", "GENERATE_FIXTURES", "GENERATE_KNOCKOUT", "COMPLETE", "ARCHIVE", "CANCEL"]),
});
export type CompetitionStateRequest = z.infer<typeof competitionStateRequestSchema>;

export const competitionTeamRegisterRequestSchema = z.object({
  teamId: z.string().uuid(),
});
export type CompetitionTeamRegisterRequest = z.infer<typeof competitionTeamRegisterRequestSchema>;

export const competitionRegistrationDecisionRequestSchema = z.object({
  status: z.enum(["ACCEPTED", "REJECTED"]),
  seed: z.number().int().min(1).max(128).nullable().optional(),
});
export type CompetitionRegistrationDecisionRequest = z.infer<typeof competitionRegistrationDecisionRequestSchema>;

export const competitionInviteTeamRequestSchema = z.object({
  teamId: z.string().uuid(),
  seed: z.number().int().min(1).max(128).nullable().optional(),
});
export type CompetitionInviteTeamRequest = z.infer<typeof competitionInviteTeamRequestSchema>;

export const competitionRegistrationResponseRequestSchema = z.object({
  status: z.enum(["ACCEPTED", "REJECTED"]),
});
export type CompetitionRegistrationResponseRequest = z.infer<typeof competitionRegistrationResponseRequestSchema>;

export const competitionFeeUpdateRequestSchema = z.object({
  status: competitionFeeStatusSchema,
  paymentReference: z.string().trim().max(120).optional().or(z.literal("")),
});
export type CompetitionFeeUpdateRequest = z.infer<typeof competitionFeeUpdateRequestSchema>;

export const competitionSeedUpdateRequestSchema = z.object({
  seed: z.number().int().min(1).max(128).nullable(),
});
export type CompetitionSeedUpdateRequest = z.infer<typeof competitionSeedUpdateRequestSchema>;

export const competitionMediaPostCreateRequestSchema = z.object({
  body: z.string().trim().min(1).max(2_000),
  imageUrl: z.string().url().max(2_000).nullable().optional(),
});
export type CompetitionMediaPostCreateRequest = z.infer<typeof competitionMediaPostCreateRequestSchema>;

export const competitionMediaPostStatusRequestSchema = z.object({
  published: z.boolean(),
});
export type CompetitionMediaPostStatusRequest = z.infer<typeof competitionMediaPostStatusRequestSchema>;

export const competitionMediaPostDtoSchema = z.object({
  id: z.string().uuid(),
  competitionId: z.string().uuid(),
  body: z.string(),
  imageUrl: z.string().nullable(),
  status: z.enum(["PUBLISHED", "UNPUBLISHED"]),
  publishedAt: isoDateTimeSchema,
  unpublishedAt: isoDateTimeSchema.nullable(),
});
export type CompetitionMediaPostDto = z.infer<typeof competitionMediaPostDtoSchema>;

export const competitionMatchScheduleRequestSchema = z.object({
  areaId: z.string().uuid(),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  refereeUserId: z.string().uuid().nullable().optional(),
}).superRefine((value, ctx) => {
  if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Match end must be after start." });
  }
});
export type CompetitionMatchScheduleRequest = z.infer<typeof competitionMatchScheduleRequestSchema>;

export const playerMatchStatInputSchema = z.object({
  playerUserId: z.string().uuid(),
  teamId: z.string().uuid(),
  appeared: z.boolean().default(true),
  goals: z.number().int().min(0).max(50).default(0),
  assists: z.number().int().min(0).max(50).default(0),
  yellowCards: z.number().int().min(0).max(10).default(0),
  redCards: z.number().int().min(0).max(3).default(0),
  cleanSheet: z.boolean().default(false),
  playerOfMatch: z.boolean().default(false),
});
export type PlayerMatchStatInput = z.infer<typeof playerMatchStatInputSchema>;

export const competitionMatchResultRequestSchema = z.object({
  homeScore: z.number().int().min(0).max(99),
  awayScore: z.number().int().min(0).max(99),
  correctionReason: z.string().trim().min(3).max(500).optional(),
  confirmImpact: z.boolean().default(false),
  playerStats: z.array(playerMatchStatInputSchema).max(80).default([]),
});
export type CompetitionMatchResultRequest = z.infer<typeof competitionMatchResultRequestSchema>;

export const competitionTeamDtoSchema = z.object({
  teamId: z.string().uuid(),
  offline: z.boolean().optional(),
  teamName: z.string(),
  logoUrl: z.string().nullable(),
  status: competitionRegistrationStatusSchema,
  seed: z.number().int().nullable(),
  groupId: z.string().uuid().nullable(),
  groupName: z.string().nullable(),
  feeStatus: competitionFeeStatusSchema,
  feePaymentReference: z.string().nullable(),
  feeConfirmedAt: isoDateTimeSchema.nullable(),
});
export type CompetitionTeamDto = z.infer<typeof competitionTeamDtoSchema>;

export const competitionMatchDtoSchema = z.object({
  id: z.string().uuid(),
  competitionId: z.string().uuid(),
  groupId: z.string().uuid().nullable(),
  groupName: z.string().nullable(),
  stage: competitionMatchStageSchema,
  roundNumber: z.number().int().min(1),
  slotNumber: z.number().int().min(1),
  homeTeamId: z.string().uuid().nullable(),
  homeTeamName: z.string().nullable(),
  awayTeamId: z.string().uuid().nullable(),
  awayTeamName: z.string().nullable(),
  areaId: z.string().uuid().nullable(),
  areaName: z.string().nullable(),
  startsAt: isoDateTimeSchema.nullable(),
  endsAt: isoDateTimeSchema.nullable(),
  status: competitionMatchStatusSchema,
  homeScore: z.number().int().nullable(),
  awayScore: z.number().int().nullable(),
  winnerTeamId: z.string().uuid().nullable(),
  nextMatchId: z.string().uuid().nullable(),
  nextMatchSide: z.enum(["HOME", "AWAY"]).nullable(),
  refereeUserId: z.string().uuid().nullable(),
});
export type CompetitionMatchDto = z.infer<typeof competitionMatchDtoSchema>;

/** Public match-specific recorded player figures; no private contact or unconfirmed lineup data. */
export const competitionPublicMatchPlayerSchema=z.object({
  playerUserId:z.string().uuid(),teamId:z.string().uuid(),
  publicDisplayName:z.string(),teamName:z.string(),
  appeared:z.boolean(),goals:z.number().int().min(0),
  assists:z.number().int().min(0),yellowCards:z.number().int().min(0),
  redCards:z.number().int().min(0),cleanSheet:z.boolean(),playerOfMatch:z.boolean(),
});
export type CompetitionPublicMatchPlayer=z.infer<typeof competitionPublicMatchPlayerSchema>;
export const competitionPublicMatchDetailSchema=z.object({
  match:competitionMatchDtoSchema,playerStats:z.array(competitionPublicMatchPlayerSchema),
});
export type CompetitionPublicMatchDetail=z.infer<typeof competitionPublicMatchDetailSchema>;

export const competitionStandingRowDtoSchema = z.object({
  position: z.number().int().min(1),
  groupId: z.string().uuid().nullable().optional(),
  groupName: z.string().nullable().optional(),
  teamId: z.string().uuid(),
  teamName: z.string(),
  played: z.number().int().min(0),
  wins: z.number().int().min(0),
  draws: z.number().int().min(0),
  losses: z.number().int().min(0),
  goalsFor: z.number().int().min(0),
  goalsAgainst: z.number().int().min(0),
  goalDifference: z.number().int(),
  points: z.number().int(),
});
export type CompetitionStandingRowDto = z.infer<typeof competitionStandingRowDtoSchema>;

export const playerCompetitionStatDtoSchema = z.object({
  playerUserId: z.string().uuid(),
  publicDisplayName: z.string(),
  teamId: z.string().uuid(),
  teamName: z.string(),
  appearances: z.number().int().min(0),
  goals: z.number().int().min(0),
  assists: z.number().int().min(0),
  yellowCards: z.number().int().min(0),
  redCards: z.number().int().min(0),
  cleanSheets: z.number().int().min(0),
  playerOfMatchAwards: z.number().int().min(0),
});
export type PlayerCompetitionStatDto = z.infer<typeof playerCompetitionStatDtoSchema>;

/** Aggregate recorded cards for accepted teams. Contains NO player identities;
 * includes disciplinary events from players whose profiles are not public. */
export const competitionTeamDisciplineDtoSchema=z.object({
  teamId:z.string().uuid(),
  yellowCards:z.number().int().min(0),
  redCards:z.number().int().min(0),
});
export type CompetitionTeamDisciplineDto=z.infer<typeof competitionTeamDisciplineDtoSchema>;

export const competitionDtoSchema = z.object({
  id: z.string().uuid(),
  venueId: z.string().uuid(),
  venueName: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  logoUrl: z.string().nullable(),
  coverImageUrl: z.string().nullable(),
  format: competitionFormatSchema,
  status: competitionStatusSchema,
  published: z.boolean(),
  maxTeams: z.number().int(),
  registrationFeeAfn: z.number().int(),
  winPoints: z.number().int(),
  drawPoints: z.number().int(),
  lossPoints: z.number().int(),
  tieBreakOrder: z.array(competitionTieBreakSchema),
  groupCount: z.number().int().nullable(),
  qualifiersPerGroup: z.number().int().nullable(),
  registrationClosesAt: isoDateTimeSchema.nullable(),
  matchDurationMinutes: z.number().int().min(20).max(180),
  startsAt: isoDateTimeSchema.nullable(),
  endsAt: isoDateTimeSchema.nullable(),
  teams: z.array(competitionTeamDtoSchema),
  matches: z.array(competitionMatchDtoSchema),
  standings: z.array(competitionStandingRowDtoSchema),
  playerStats: z.array(playerCompetitionStatDtoSchema),
  /** Optional for legacy public snapshots; absent is NOT a zero-card report. */
  teamDisciplineStats:z.array(competitionTeamDisciplineDtoSchema).optional(),
  championTeamId: z.string().uuid().nullable(),
  rewards:z.array(competitionRewardSchema),
});
export type CompetitionDto = z.infer<typeof competitionDtoSchema>;

export const competitionListItemDtoSchema = competitionDtoSchema.omit({
  teams: true,
  matches: true,
  standings: true,
  playerStats: true,
  teamDisciplineStats: true,
  championTeamId: true,
  rewards: true,
}).extend({
  acceptedTeams: z.number().int().min(0),
  /** Most recent public media image used only as a directory fallback, until dedicated branding is available. */
  coverImageUrl: z.string().nullable().optional(),
});
export type CompetitionListItemDto = z.infer<typeof competitionListItemDtoSchema>;

/** Only returned to an authenticated user for a team they actively belong to or manage.
 * No private fee reference or other team's application is exposed. */
export const competitionParticipationDtoSchema=z.object({
  competitionId:z.string().uuid(),
  teamId:z.string().uuid(),
  teamName:z.string(),
  status:competitionRegistrationStatusSchema,
  feeStatus:competitionFeeStatusSchema,
  isManager:z.boolean(),
  canRespond:z.boolean(),
  canWithdraw:z.boolean(),
});
export type CompetitionParticipationDto=z.infer<typeof competitionParticipationDtoSchema>;
export const competitionParticipationsResponseSchema=z.object({
  participations:z.array(competitionParticipationDtoSchema),
});
export type CompetitionParticipationsResponse=z.infer<typeof competitionParticipationsResponseSchema>;


/** Server-filtered, paginated public competition discovery; private scopes require a token. */
export const competitionDiscoveryScopeSchema=z.enum([
  "all","registration","ongoing","popular","following","mine","ongoingFollowedVenues",
]);
export const competitionDiscoverySortSchema=z.enum([
  "recommended","starting","popular","newest","closing","feeLow",
]);
const competitionDiscoveryDate=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{
  const date=new Date(value+"T12:00:00Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
},"Invalid calendar date");
export const competitionDiscoveryQuerySchema=z.object({
  q:z.string().trim().max(120).default(""),
  province:z.string().trim().max(80).default(""),
  city:z.string().trim().max(80).default(""),
  status:competitionStatusSchema.exclude(["DRAFT","CANCELLED"]).optional(),
  /** Apply the venue constraint in SQL before pagination, counts and results. */
  venueId:z.string().uuid().optional(),
  format:competitionFormatSchema.optional(),
  fee:z.enum(["any","free","paid"]).default("any"),
  minFee:z.coerce.number().int().min(0).max(10_000_000).optional(),
  maxFee:z.coerce.number().int().min(0).max(10_000_000).optional(),
  from:competitionDiscoveryDate.optional(),
  to:competitionDiscoveryDate.optional(),
  sort:competitionDiscoverySortSchema.default("recommended"),
  scope:competitionDiscoveryScopeSchema.default("all"),
  phase:z.enum(["all","active","upcoming","history"]).default("all"),
  page:z.coerce.number().int().min(1).max(500).default(1),
  limit:z.coerce.number().int().min(1).max(30).default(12),
}).superRefine((value,ctx)=>{
  if(value.minFee!==undefined&&value.maxFee!==undefined&&value.minFee>value.maxFee)
    ctx.addIssue({code:"custom",path:["maxFee"],message:"Maximum fee cannot be below minimum fee."});
  if(value.from&&value.to&&value.from>value.to)
    ctx.addIssue({code:"custom",path:["to"],message:"End date must be on or after start date."});
});
export type CompetitionDiscoveryQuery=z.infer<typeof competitionDiscoveryQuerySchema>;

/** One paginated list of public matches played at this actual venue, not other fields. */
export const venueMatchQuerySchema=z.object({
  scope:z.enum(["upcoming","results"]).default("upcoming"),
  competitionId:z.string().uuid().optional(),
  teamId:z.string().uuid().optional(),
  year:z.coerce.number().int().min(2000).max(2100).optional(),
  month:z.coerce.number().int().min(1).max(12).optional(),
  week:z.coerce.number().int().min(1).max(53).optional(),
  page:z.coerce.number().int().min(1).max(500).default(1),
  limit:z.coerce.number().int().min(1).max(25).default(12),
});
export type VenueMatchQuery=z.infer<typeof venueMatchQuerySchema>;
export const venueMatchItemSchema=z.object({
  id:z.string().uuid(),
  competitionId:z.string().uuid(),
  competitionName:z.string(),
  startsAt:isoDateTimeSchema.nullable(),
  endsAt:isoDateTimeSchema.nullable(),
  stage:competitionMatchStageSchema,
  roundNumber:z.number().int().min(1),
  homeTeamId:z.string().uuid().nullable(),
  awayTeamId:z.string().uuid().nullable(),
  homeTeamName:z.string().nullable(),
  awayTeamName:z.string().nullable(),
  homeLogoUrl:z.string().nullable(),
  awayLogoUrl:z.string().nullable(),
  homeScore:z.number().int().nullable(),
  awayScore:z.number().int().nullable(),
  status:competitionMatchStatusSchema,
});
export type VenueMatchItem=z.infer<typeof venueMatchItemSchema>;
export const venueMatchPageSchema=z.object({
  venueId:z.string().uuid(),
  matches:z.array(venueMatchItemSchema),
  total:z.number().int().nonnegative(),page:z.number().int().positive(),
  limit:z.number().int().positive(),hasMore:z.boolean(),
  facets:z.object({
    competitions:z.array(z.object({id:z.string().uuid(),name:z.string()})),
    teams:z.array(z.object({id:z.string().uuid(),name:z.string()})),
    years:z.array(z.number().int()),months:z.array(z.number().int()),
    weeks:z.array(z.number().int()),
  }),
});
export type VenueMatchPage=z.infer<typeof venueMatchPageSchema>;
export const competitionDiscoveryItemSchema=competitionListItemDtoSchema.extend({
  province:z.string(),city:z.string(),followerCount:z.number().int().nonnegative(),
});
export type CompetitionDiscoveryItem=z.infer<typeof competitionDiscoveryItemSchema>;
export const competitionDiscoveryResponseSchema=z.object({
  competitions:z.array(competitionDiscoveryItemSchema),
  total:z.number().int().nonnegative(),page:z.number().int().positive(),
  limit:z.number().int().positive(),hasMore:z.boolean(),
  facets:z.object({provinces:z.array(z.string()),cities:z.array(z.string())}),
});
export type CompetitionDiscoveryResponse=z.infer<typeof competitionDiscoveryResponseSchema>;


export const notificationTypeSchema = z.enum(["BOOKING_CONFIRMED", "BOOKING_CANCELLED", "BOOKING_REQUEST", "TEAM_JOIN_REQUEST", "TEAM_JOIN_DECISION", "SLOT_AVAILABLE", "SLOT_PROMOTION", "VENUE_POST", "TEAM_INVITATION", "COMPETITION_UPDATE", "TEAM_ACTIVITY", "TEAM_CHALLENGE", "TEAM_ANNOUNCEMENT", "ADMIN_ANNOUNCEMENT"]);
export type NotificationType = z.infer<typeof notificationTypeSchema>;

export const notificationDtoSchema = z.object({
  id: z.string().uuid(),
  type: notificationTypeSchema,
  title: z.string(),
  body: z.string(),
  deepLink: z.string(),
  data: z.record(z.string(), z.unknown()),
  readAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});
export type NotificationDto = z.infer<typeof notificationDtoSchema>;

export const notificationListFilterSchema=z.enum(["ALL","UNREAD","BOOKINGS","VENUES","TEAMS","COMPETITIONS"]);
export type NotificationListFilter=z.infer<typeof notificationListFilterSchema>;
export const notificationListResponseSchema=z.object({
  notifications:z.array(notificationDtoSchema),
  nextCursor:z.string().nullable().optional(),
  total:z.number().int().nonnegative(),
  unreadCount:z.number().int().nonnegative(),
  hasMore:z.boolean(),
  generatedAt:isoDateTimeSchema,
});
export type NotificationListResponse=z.infer<typeof notificationListResponseSchema>;
export const venueNotificationPageSchema=z.object({
  venueId:z.string().uuid(),
  notifications:z.array(notificationDtoSchema),
  total:z.number().int().nonnegative(),
  unreadCount:z.number().int().nonnegative(),
  page:z.number().int().positive(),
  limit:z.number().int().positive(),
  hasMore:z.boolean(),
});
export type VenueNotificationPage=z.infer<typeof venueNotificationPageSchema>;

export const notificationPreferencesSchema = z.object({
  inAppEnabled: z.boolean(),
  pushEnabled: z.boolean(),
  promotionsEnabled: z.boolean(),
  venuePostsEnabled: z.boolean(),
  teamInvitesEnabled: z.boolean(),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export const notificationPreferencesUpdateSchema = notificationPreferencesSchema.partial();
export type NotificationPreferencesUpdate = z.infer<typeof notificationPreferencesUpdateSchema>;

export const pushDeviceRegisterRequestSchema = z.object({
  expoPushToken: z.string().trim().min(20).max(220),
  platform: z.enum(["ANDROID", "IOS"]),
});
export type PushDeviceRegisterRequest = z.infer<typeof pushDeviceRegisterRequestSchema>;

export type ApiErrorBody = {
  error: { code: string; message: string; requestId?: string; details?: unknown };
};

export function normalizeAfghanistanPhone(value: string): string {
  const compact = value.replace(/[\s()-]/g, "");
  if (/^07\d{8}$/.test(compact)) return `+93${compact.slice(1)}`;
  if (/^93\d{9}$/.test(compact)) return `+${compact}`;
  if (/^\+93\d{9}$/.test(compact)) return compact;
  throw new Error("INVALID_AFGHANISTAN_PHONE");
}

export function normalizeUsername(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.toLowerCase() : null;
}

export type LeagueFormResult="W"|"D"|"L";

/** Results for the most recent five finalized table-stage fixtures, oldest first.
 * Default stays LEAGUE to preserve existing consumers; GROUP is used for group tables. */
export function lastFiveLeagueResults(
  matches:CompetitionMatchDto[],teamId:string,stage:"LEAGUE"|"GROUP"="LEAGUE",
):LeagueFormResult[]{
  return matches.filter(match=>
    match.stage===stage &&
    (match.status==="COMPLETED"||match.status==="CORRECTED") &&
    match.homeScore!==null && match.awayScore!==null &&
    (match.homeTeamId===teamId||match.awayTeamId===teamId)
  ).sort((a,b)=>{
    // Prefer actual played dates. Round + slot give deterministic order for backfilled games.
    const timeCompare=(b.endsAt??b.startsAt??"").localeCompare(a.endsAt??a.startsAt??"");
    return timeCompare||b.roundNumber-a.roundNumber||b.slotNumber-a.slotNumber||b.id.localeCompare(a.id);
  }).slice(0,5).reverse().map(match=>{
    const home=match.homeTeamId===teamId;
    const scored=home?match.homeScore!:match.awayScore!;
    const conceded=home?match.awayScore!:match.homeScore!;
    return scored>conceded?"W":scored<conceded?"L":"D";
  });
}

/** Pure, stable UUID-based offline event reconciliation; never rely on positional matching. */
export function partitionRefereeReplay<T extends {id:string}>(
  pending:ReadonlyArray<T>,remote:ReadonlyArray<{id:string}>,
):{acknowledged:T[];toReplay:T[]}{
  const ids=new Set(remote.map(item=>item.id));
  return {acknowledged:pending.filter(item=>ids.has(item.id)),
    toReplay:pending.filter(item=>!ids.has(item.id))};
}

/** Attendance is independent of reservation status and never inferred from elapsed time. */
export const attendanceStateSchema=z.enum(["UNKNOWN","CHECKED_IN","COMPLETED","NO_SHOW"]);
export type AttendanceState=z.infer<typeof attendanceStateSchema>;
export const attendanceActionSchema=z.enum(["CHECK_IN","COMPLETE","NO_SHOW","CORRECT"]);
export type AttendanceAction=z.infer<typeof attendanceActionSchema>;
export const attendanceUpdateSchema=z.object({
 action:attendanceActionSchema,
 expectedRevision:z.number().int().min(0).max(100),
 target:attendanceStateSchema.optional(),
 reason:z.string().trim().max(240).optional(),
}).strict().superRefine((v,ctx)=>{
 if((v.action==="CORRECT"||v.action==="NO_SHOW")&&(!v.reason||v.reason.length<3))ctx.addIssue({code:"custom",path:["reason"],message:"A reason is required."});
 if((v.action==="CORRECT")!==Boolean(v.target))ctx.addIssue({code:"custom",path:["target"],message:"Target is required only for corrections."});
});
export type AttendanceUpdate=z.infer<typeof attendanceUpdateSchema>;
export const attendanceEventSchema=z.object({
 revision:z.number().int().positive(),action:attendanceActionSchema,previous:attendanceStateSchema,state:attendanceStateSchema,
 reason:z.string().nullable(),recordedAt:isoDateTimeSchema,actorUserId:z.string().uuid().nullable(),
});
export type AttendanceEvent=z.infer<typeof attendanceEventSchema>;
export const attendanceSummarySchema=z.object({bookingId:z.string().uuid(),state:attendanceStateSchema,revision:z.number().int().nonnegative(),recordedAt:isoDateTimeSchema.nullable()});
export type AttendanceSummary=z.infer<typeof attendanceSummarySchema>;
export const ownerAttendanceSchema=attendanceSummarySchema.extend({booking:bookingDtoSchema,history:z.array(attendanceEventSchema),allowed:z.array(attendanceActionSchema),correctionTargets:z.array(attendanceStateSchema)});
export type OwnerAttendance=z.infer<typeof ownerAttendanceSchema>;

/** Phase 32: venue-scoped booking relationships, not a global user directory. */
export const ownerCustomerKindSchema=z.enum(["ACCOUNT","MANUAL"]);
export const ownerCustomerSegmentSchema=z.enum(["PROSPECTIVE","NEW","REPEAT","LOYAL","AT_RISK","LAPSED","MANUAL"]);
export const ownerCustomerQuerySchema=z.object({
 page:z.coerce.number().int().min(1).max(1000).default(1),
 pageSize:z.coerce.number().int().min(1).max(30).default(15),
 q:z.string().trim().max(100).default(""),
 segment:ownerCustomerSegmentSchema.optional(),
 sort:z.enum(["recent","loyalty","retention"]).default("recent"),
});
export type OwnerCustomerQuery=z.infer<typeof ownerCustomerQuerySchema>;
export type OwnerCustomerKind=z.infer<typeof ownerCustomerKindSchema>;
export type OwnerCustomerSegment=z.infer<typeof ownerCustomerSegmentSchema>;
export type OwnerCustomerRow={
 id:string;kind:OwnerCustomerKind;name:string|null;segment:OwnerCustomerSegment;
 bookingCount:number;qualifyingCount:number;attendedCount:number;noShowCount:number;
 cancelledCount:number;pendingCount:number;upcomingCount:number;bookingValueAfn:number;
 firstBookingAt:string;lastBookingAt:string;lastQualifyingAt:string|null;nextBookingAt:string|null;
};
export type OwnerCustomerSummary={
 accounts:number;manualRecords:number;qualifyingAccounts:number;repeatAccounts:number;
 loyalAccounts:number;atRiskAccounts:number;lapsedAccounts:number;newAccounts:number;
 prospectiveAccounts:number;upcomingAccounts:number;
};
export type OwnerCustomerDirectory={venueId:string;generatedAt:string;items:OwnerCustomerRow[];summary:OwnerCustomerSummary;page:number;pageSize:number;total:number;hasMore:boolean};
export const ownerCustomerHistoryQuerySchema=z.object({page:z.coerce.number().int().min(1).max(1000).default(1),pageSize:z.coerce.number().int().min(1).max(30).default(15)});
export type OwnerCustomerHistoryQuery=z.infer<typeof ownerCustomerHistoryQuerySchema>;
export type OwnerCustomerHistoryItem={id:string;areaName:string;source:BookingSource;status:BookingStatus;startsAt:string;endsAt:string;priceAfn:number;attendance:"UNKNOWN"|"CHECKED_IN"|"COMPLETED"|"NO_SHOW"};
export type OwnerCustomerDetail={venueId:string;generatedAt:string;customer:OwnerCustomerRow;history:OwnerCustomerHistoryItem[];page:number;pageSize:number;total:number;hasMore:boolean};

/** Phase 85 — venue-scoped staff administration, not a permission grant. */
export const venueStaffPermissionSchema=z.enum(["VIEW_RESERVATIONS","CREATE_RESERVATIONS","MANAGE_RESERVATIONS","MANAGE_SLOTS","CHECK_IN_CUSTOMERS","VIEW_PAYMENTS","RECORD_PAYMENTS","MANAGE_PROMOTIONS","VIEW_ANALYTICS"]);
export type VenueStaffPermission=z.infer<typeof venueStaffPermissionSchema>;
export const venueStaffPermissionsSchema=venueStaffPermissionSchema.array().max(9).refine(v=>new Set(v).size===v.length,"Duplicate permission");
export const venueStaffCreateSchema=z.object({displayName:z.string().trim().min(2).max(80),permissions:venueStaffPermissionsSchema,preferredLanguage:languageCodeSchema.default("fa-AF")}).strict();
export type VenueStaffCreate=z.input<typeof venueStaffCreateSchema>;
export const venueStaffEditSchema=z.object({displayName:z.string().trim().min(2).max(80),permissions:venueStaffPermissionsSchema,expectedUpdatedAt:isoDateTimeSchema}).strict();
export type VenueStaffEdit=z.infer<typeof venueStaffEditSchema>;
export const venueStaffActionSchema=z.object({expectedUpdatedAt:isoDateTimeSchema}).strict();
export type VenueStaffAction=z.infer<typeof venueStaffActionSchema>;
export const venueStaffDtoSchema=z.object({userId:z.string().uuid(),displayName:z.string(),username:z.string().nullable(),status:z.enum(["PENDING","ACTIVE","SUSPENDED"]),permissions:venueStaffPermissionsSchema,mustChangeCredentials:z.boolean(),credentialExpiresAt:isoDateTimeSchema.nullable(),credentialsChangedAt:isoDateTimeSchema.nullable(),createdAt:isoDateTimeSchema,updatedAt:isoDateTimeSchema});
export type VenueStaffDto=z.infer<typeof venueStaffDtoSchema>;
export const venueStaffDirectorySchema=z.object({venueId:z.string().uuid(),staff:venueStaffDtoSchema.array(),canManage:z.boolean()});
export type VenueStaffDirectory=z.infer<typeof venueStaffDirectorySchema>;
export const venueStaffIssueSchema=z.object({staff:venueStaffDtoSchema,credentials:z.object({username:usernameSchema,password:passwordSchema,expiresAt:isoDateTimeSchema})});
export type VenueStaffIssue=z.infer<typeof venueStaffIssueSchema>;

/** Phase 86: temporary credential exchange is not a login session. */
export const staffFirstLoginSchema=z.object({clientPlatform:z.literal("MOBILE"),temporaryUsername:usernameSchema,temporaryPassword:passwordSchema,username:usernameSchema,password:newPasswordSchema,confirmPassword:newPasswordSchema}).strict().superRefine((v,ctx)=>{
 if(v.username.toLowerCase()===v.temporaryUsername.toLowerCase())ctx.addIssue({code:"custom",path:["username"],message:"Choose a different username."});
 if(v.password===v.temporaryPassword)ctx.addIssue({code:"custom",path:["password"],message:"Choose a different password."});
 if(v.password!==v.confirmPassword)ctx.addIssue({code:"custom",path:["confirmPassword"],message:"Passwords do not match."});
});
export type StaffFirstLogin=z.input<typeof staffFirstLoginSchema>;
export const staffAccessSchema=z.object({venueId:z.string().uuid(),venueName:z.string(),permissions:venueStaffPermissionsSchema});
export type StaffAccess=z.infer<typeof staffAccessSchema>;

/** Phase 87 operational staff contracts. Booking receipts never represent subscription payments. */
export const staffPaymentRequestSchema=z.object({amountAfn:z.number().int().min(1).max(1000000),method:z.enum(["CASH","TRANSFER"]),requestId:z.string().uuid()}).strict();
export type StaffPaymentRequest=z.infer<typeof staffPaymentRequestSchema>;
export const staffPaymentDtoSchema=z.object({id:z.string().uuid(),bookingId:z.string().uuid(),amountAfn:z.number().int().positive(),method:z.enum(["CASH","TRANSFER"]),recordedByUserId:z.string().uuid().nullable(),recordedAt:isoDateTimeSchema});
export type StaffPaymentDto=z.infer<typeof staffPaymentDtoSchema>;
export const staffPaymentSummarySchema=z.object({bookingId:z.string().uuid(),priceAfn:z.number().int().nonnegative(),receivedAfn:z.number().int().nonnegative(),receipts:staffPaymentDtoSchema.array()});
export type StaffPaymentSummary=z.infer<typeof staffPaymentSummarySchema>;
export const staffReservationActionSchema=z.object({action:z.enum(["APPROVE","CANCEL"]),expectedStatus:z.enum(["PENDING","CONFIRMED"]),reason:z.string().trim().max(240).optional()}).strict();
export type StaffReservationAction=z.infer<typeof staffReservationActionSchema>;
export const staffWorkItemSchema=z.object({id:z.string().uuid(),areaId:z.string().uuid(),areaName:z.string(),startsAt:isoDateTimeSchema,endsAt:isoDateTimeSchema,status:bookingStatusSchema});
export type StaffWorkItem=z.infer<typeof staffWorkItemSchema>;

export const staffAttendanceSchema=ownerAttendanceSchema.pick({state:true,revision:true,allowed:true,correctionTargets:true});
export type StaffAttendance=z.infer<typeof staffAttendanceSchema>;
export const staffBlockSchema=z.object({id:z.string().uuid(),areaId:z.string().uuid(),areaName:z.string(),startsAt:isoDateTimeSchema,endsAt:isoDateTimeSchema,reason:z.string().nullable()});
export type StaffBlock=z.infer<typeof staffBlockSchema>;
export const staffAnalyticsSchema=z.object({counts:z.array(z.object({status:bookingStatusSchema,count:z.number().int().nonnegative()}))});
export type StaffAnalytics=z.infer<typeof staffAnalyticsSchema>;
