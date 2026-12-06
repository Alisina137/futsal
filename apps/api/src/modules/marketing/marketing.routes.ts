import { Router, raw } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  promotionCreateRequestSchema,
  socialEntityTypeSchema,
  socialUserPostCreateRequestSchema,
  socialPostCommentCreateRequestSchema,
  socialPostCommentUpdateRequestSchema,
  venuePostCreateRequestSchema,
  venuePostScheduleRequestSchema,
  venuePostUpdateRequestSchema,
  venuePostVisibilitySchema,
  venueMediaBrowseQuerySchema,
  venueMediaAssetPurposeSchema,
  venueMediaPageUpdateRequestSchema,
} from "@leaguekick/contracts";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { errors } from "../../lib/errors.js";
import type { TokenService } from "../auth/token.service.js";
import type { MarketingService } from "./marketing.service.js";

const routeIdSchema = z.string().uuid();

export function createPublicMarketingRouter(marketing: MarketingService, tokens: TokenService) {
  const router = Router();
  router.use(rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: "draft-8", legacyHeaders: false }));

  router.get("/feed", async (_request, response, next) => {
    try { response.json(await marketing.feed()); }
    catch (error) { next(error); }
  });

  router.get("/media-assets/:assetId/:publicToken", async (request, response, next) => {
    try {
      const assetId=routeIdSchema.parse(request.params.assetId);
      const publicToken=z.string().regex(/^[A-Za-z0-9_-]{32,64}$/).parse(request.params.publicToken);
      const asset=await marketing.publicMediaAsset(assetId,publicToken);
      response.setHeader("Content-Type",asset.mimeType);
      response.setHeader("Content-Length",String(asset.byteSize));
      response.setHeader("Cache-Control","public, max-age=31536000, immutable");
      response.setHeader("Cross-Origin-Resource-Policy","cross-origin");
      response.send(Buffer.from(asset.dataBase64,"base64"));
    } catch (error) { next(error); }
  });

  // Venue-scoped promotional discovery is public but never an availability promise.
  router.get("/promotions/venues/:venueId",async(request,response,next)=>{
    try{
      response.json(await marketing.venuePromotions(routeIdSchema.parse(request.params.venueId)));
    }catch(error){next(error);}
  });

  router.get("/promotions/:promotionId", async (request, response, next) => {
    try {
      const promotionId = routeIdSchema.parse(request.params.promotionId);
      response.json({ promotion: await marketing.getPromotion(promotionId) });
    } catch (error) { next(error); }
  });

  router.get("/posts/:postId", async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      response.json({ post: await marketing.getPublicPost(postId) });
    } catch (error) { next(error); }
  });

  router.get("/feed/following", requireAuth(tokens), async (request, response, next) => {
    try { response.json(await marketing.feed(request.auth!.userId, true)); }
    catch (error) { next(error); }
  });


  router.get("/social/people/:userId",requireAuth(tokens),async(request,response,next)=>{
    try{
      const id=routeIdSchema.parse(request.params.userId);
      response.json(await marketing.publicUserProfile(request.auth!.userId,id));
    }catch(error){next(error);}
  });

  router.get("/social/post-images/:assetId/:publicToken", async(request,response,next)=>{
    try{
      const id=routeIdSchema.parse(request.params.assetId);
      const token=z.string().regex(/^[A-Za-z0-9_-]{32,64}$/).parse(request.params.publicToken);
      const image=await marketing.publicUserPostImage(id,token);
      response.setHeader("Content-Type",image.mimeType);
      response.setHeader("Content-Length",String(image.byteSize));
      response.setHeader("Cache-Control","public,max-age=31536000,immutable");
      response.setHeader("Cross-Origin-Resource-Policy","cross-origin");
      response.send(Buffer.from(image.dataBase64,"base64"));
    }catch(error){next(error);}
  });

  const personalPostLimiter=rateLimit({windowMs:60_000,limit:10,standardHeaders:"draft-8",legacyHeaders:false});

  router.post("/social/post-images",requireAuth(tokens),personalPostLimiter,
    raw({type:"image/*",limit:"5mb"}),async(request,response,next)=>{
      try{
        const type=String(request.headers["content-type"]??"").split(";")[0]!.trim();
        if(!Buffer.isBuffer(request.body))throw errors.badRequest("MEDIA_BODY_REQUIRED","Choose a photo.");
        response.status(201).json(await marketing.createUserPostImage(request.auth!.userId,type,request.body));
      }catch(error){next(error);}
    });

  router.post("/social/user-posts",requireAuth(tokens),personalPostLimiter,async(request,response,next)=>{
    try{
      const input=socialUserPostCreateRequestSchema.parse(request.body);
      response.status(201).json(await marketing.createUserPost(request.auth!.userId,input));
    }catch(error){next(error);}
  });

  router.delete("/social/user-posts/:postId",requireAuth(tokens),personalPostLimiter,async(request,response,next)=>{
    try{
      const id=routeIdSchema.parse(request.params.postId);
      response.json(await marketing.deleteUserPost(request.auth!.userId,id));
    }catch(error){next(error);}
  });

  router.get("/social/discovery/:entityType",requireAuth(tokens),async(request,response,next)=>{
    try{
      const entityType=z.enum(["TEAM","COMPETITION"]).parse(String(request.params.entityType).toUpperCase());
      response.json(await marketing.socialDirectoryDiscovery(request.auth!.userId,entityType));
    }catch(error){next(error);}
  });

  router.get("/social/venues/most-followed",async(_request,response,next)=>{
    try{response.json(await marketing.mostFollowedVenues());}
    catch(error){next(error);}
  });

  router.get("/social/venues/followed",requireAuth(tokens),async(request,response,next)=>{
    try{
      response.json(await marketing.followedVenues(request.auth!.userId));
    }catch(error){next(error);}
  });

  router.get("/social/feed", requireAuth(tokens), async (request, response, next) => {
    try { response.json(await marketing.socialFeed(request.auth!.userId)); }
    catch (error) { next(error); }
  });

  router.get("/social/follows/:entityType/:entityId", requireAuth(tokens), async (request, response, next) => {
    try {
      const entityType = socialEntityTypeSchema.parse(String(request.params.entityType).toUpperCase());
      const entityId = routeIdSchema.parse(request.params.entityId);
      response.json(await marketing.socialFollowState(request.auth!.userId, entityType, entityId));
    } catch (error) { next(error); }
  });

  router.post("/social/follows/:entityType/:entityId", requireAuth(tokens), async (request, response, next) => {
    try {
      const entityType = socialEntityTypeSchema.parse(String(request.params.entityType).toUpperCase());
      const entityId = routeIdSchema.parse(request.params.entityId);
      response.json(await marketing.socialFollow(request.auth!.userId, entityType, entityId));
    } catch (error) { next(error); }
  });

  router.delete("/social/follows/:entityType/:entityId", requireAuth(tokens), async (request, response, next) => {
    try {
      const entityType = socialEntityTypeSchema.parse(String(request.params.entityType).toUpperCase());
      const entityId = routeIdSchema.parse(request.params.entityId);
      response.json(await marketing.socialUnfollow(request.auth!.userId, entityType, entityId));
    } catch (error) { next(error); }
  });

  router.post("/social/posts/:postId/like", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      response.json({ post: await marketing.likeSocialPost(request.auth!.userId, postId) });
    } catch (error) { next(error); }
  });

  router.delete("/social/posts/:postId/like", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      response.json({ post: await marketing.unlikeSocialPost(request.auth!.userId, postId) });
    } catch (error) { next(error); }
  });

  router.get("/social/posts/:postId/comments", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      response.json(await marketing.socialComments(request.auth!.userId, postId));
    } catch (error) { next(error); }
  });

  router.post("/social/posts/:postId/comments", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      const input = socialPostCommentCreateRequestSchema.parse(request.body);
      response.status(201).json({ comment: await marketing.addSocialComment(request.auth!.userId, postId, input) });
    } catch (error) { next(error); }
  });

  router.patch("/social/posts/:postId/comments/:commentId", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      const commentId = routeIdSchema.parse(request.params.commentId);
      const input = socialPostCommentUpdateRequestSchema.parse(request.body);
      response.json({ comment: await marketing.updateSocialComment(request.auth!.userId, postId, commentId, input) });
    } catch (error) { next(error); }
  });

  router.delete("/social/posts/:postId/comments/:commentId", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      const commentId = routeIdSchema.parse(request.params.commentId);
      response.json(await marketing.deleteSocialComment(request.auth!.userId, postId, commentId));
    } catch (error) { next(error); }
  });

  router.post("/social/posts/:postId/comments/:commentId/like", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      const commentId = routeIdSchema.parse(request.params.commentId);
      response.json({ comment: await marketing.likeSocialComment(request.auth!.userId, postId, commentId) });
    } catch (error) { next(error); }
  });

  router.delete("/social/posts/:postId/comments/:commentId/like", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      const commentId = routeIdSchema.parse(request.params.commentId);
      response.json({ comment: await marketing.unlikeSocialComment(request.auth!.userId, postId, commentId) });
    } catch (error) { next(error); }
  });

  router.get("/venues/:venueId/media",async(request,response,next)=>{
    try{
      const venueId=routeIdSchema.parse(request.params.venueId);
      const query=venueMediaBrowseQuerySchema.parse(request.query);
      response.json(await marketing.browseVenueMedia(venueId,query));
    }catch(error){next(error);}
  });
  router.get("/venues/:venueId/media/following",requireAuth(tokens),async(request,response,next)=>{
    try{
      const venueId=routeIdSchema.parse(request.params.venueId);
      const query=venueMediaBrowseQuerySchema.parse(request.query);
      response.json(await marketing.browseVenueMedia(venueId,query,request.auth!.userId));
    }catch(error){next(error);}
  });

  router.get("/venues/:venueId/posts", async (request, response, next) => {
    try {
      const venueId=routeIdSchema.parse(request.params.venueId);
      response.json(await marketing.venuePosts(venueId));
    } catch (error) { next(error); }
  });

  router.get("/venues/:venueId/posts/following", requireAuth(tokens), async (request, response, next) => {
    try {
      const venueId=routeIdSchema.parse(request.params.venueId);
      response.json(await marketing.venuePosts(venueId,request.auth!.userId));
    } catch (error) { next(error); }
  });

  router.get("/social/venue-posts/:postId", requireAuth(tokens), async (request, response, next) => {
    try {
      const postId=routeIdSchema.parse(request.params.postId);
      response.json({post:await marketing.getVenuePostForUser(request.auth!.userId,postId)});
    } catch (error) { next(error); }
  });

  router.get("/venues/:venueId/follow", requireAuth(tokens), async (request, response, next) => {
    try {
      const venueId = routeIdSchema.parse(request.params.venueId);
      response.json(await marketing.followState(request.auth!.userId, venueId));
    } catch (error) { next(error); }
  });

  router.post("/venues/:venueId/follow", requireAuth(tokens), async (request, response, next) => {
    try {
      const venueId = routeIdSchema.parse(request.params.venueId);
      response.json(await marketing.follow(request.auth!.userId, venueId));
    } catch (error) { next(error); }
  });

  router.delete("/venues/:venueId/follow", requireAuth(tokens), async (request, response, next) => {
    try {
      const venueId = routeIdSchema.parse(request.params.venueId);
      response.json(await marketing.unfollow(request.auth!.userId, venueId));
    } catch (error) { next(error); }
  });

  return router;
}

export function createOwnerMarketingRouter(marketing: MarketingService, tokens: TokenService) {
  const router = Router();
  router.use(requireAuth(tokens), requireRole("VENUE_OWNER"));
  const writeLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false });

  router.get("/marketing-summary",async(request,response,next)=>{
    response.set("Cache-Control","no-store");
    try{response.json(await marketing.ownerMarketingSummary(request.auth!.userId));}catch(error){next(error);}
  });
  router.get("/media-page", async (request,response,next)=>{
    response.set("Cache-Control","no-store");
    try{response.json(await marketing.ownerMediaPage(request.auth!.userId));}
    catch(error){next(error);}
  });

  router.patch("/media-page", writeLimiter, async (request,response,next)=>{
    try{
      const input=venueMediaPageUpdateRequestSchema.parse(request.body);
      response.json(await marketing.updateOwnerMediaPage(request.auth!.userId,input));
    }catch(error){next(error);}
  });

  router.post(
    "/media-assets",
    writeLimiter,
    raw({type:"image/*",limit:"6mb"}),
    async (request,response,next)=>{
      try{
        const purpose=venueMediaAssetPurposeSchema.parse(request.query.purpose);
        const mimeType=String(request.headers["content-type"]??"").split(";")[0]!.trim().toLowerCase();
        if(!Buffer.isBuffer(request.body))throw errors.badRequest("MEDIA_BODY_REQUIRED","Choose an image to upload.");
        response.status(201).json(await marketing.createMediaAsset(request.auth!.userId,purpose,mimeType,request.body));
      }catch(error){next(error);}
    },
  );

  router.get("/promotions", async (request, response, next) => {
    response.set("Cache-Control","no-store");
    try { response.json(await marketing.listOwnerPromotions(request.auth!.userId)); }
    catch (error) { next(error); }
  });

  router.post("/promotions", writeLimiter, async (request, response, next) => {
    try {
      const input = promotionCreateRequestSchema.parse(request.body);
      response.status(201).json({ promotion: await marketing.createPromotion(request.auth!.userId, input) });
    } catch (error) { next(error); }
  });

  router.post("/promotions/:promotionId/close", writeLimiter, async (request, response, next) => {
    try {
      const promotionId = routeIdSchema.parse(request.params.promotionId);
      response.json({ promotion: await marketing.closePromotion(request.auth!.userId, promotionId) });
    } catch (error) { next(error); }
  });

  router.get("/posts", async (request, response, next) => {
    response.set("Cache-Control","no-store");
    try { response.json(await marketing.listOwnerPosts(request.auth!.userId)); }
    catch (error) { next(error); }
  });

  router.post("/posts", writeLimiter, async (request, response, next) => {
    try {
      const input = venuePostCreateRequestSchema.parse(request.body);
      response.status(201).json({ post: await marketing.createPost(request.auth!.userId, input) });
    } catch (error) { next(error); }
  });

  router.put("/posts/:postId", writeLimiter, async (request, response, next) => {
    try {
      const postId=routeIdSchema.parse(request.params.postId);
      const input=venuePostUpdateRequestSchema.parse(request.body);
      response.json({post:await marketing.updatePost(request.auth!.userId,postId,input)});
    } catch (error) { next(error); }
  });

  router.delete("/posts/:postId", writeLimiter, async (request, response, next) => {
    try {
      const postId=routeIdSchema.parse(request.params.postId);
      response.json(await marketing.deletePost(request.auth!.userId,postId));
    } catch (error) { next(error); }
  });

  router.patch("/posts/:postId/visibility", writeLimiter, async (request, response, next) => {
    try {
      const postId=routeIdSchema.parse(request.params.postId);
      const visibility=venuePostVisibilitySchema.parse(request.body?.visibility);
      response.json({post:await marketing.setPostVisibility(request.auth!.userId,postId,visibility)});
    } catch (error) { next(error); }
  });

  router.post("/posts/:postId/schedules", writeLimiter, async (request, response, next) => {
    try {
      const postId=routeIdSchema.parse(request.params.postId);
      const input=venuePostScheduleRequestSchema.parse(request.body);
      response.status(201).json({schedule:await marketing.addPostSchedule(request.auth!.userId,postId,input)});
    } catch (error) { next(error); }
  });

  router.delete("/posts/:postId/schedules/:scheduleId", writeLimiter, async (request, response, next) => {
    try {
      const postId=routeIdSchema.parse(request.params.postId);
      const scheduleId=routeIdSchema.parse(request.params.scheduleId);
      response.json({schedule:await marketing.cancelPostSchedule(request.auth!.userId,postId,scheduleId)});
    } catch (error) { next(error); }
  });

  router.post("/posts/:postId/unpublish", writeLimiter, async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      response.json({ post: await marketing.setPostPublished(request.auth!.userId, postId, false) });
    } catch (error) { next(error); }
  });

  router.post("/posts/:postId/publish", writeLimiter, async (request, response, next) => {
    try {
      const postId = routeIdSchema.parse(request.params.postId);
      response.json({ post: await marketing.setPostPublished(request.auth!.userId, postId, true) });
    } catch (error) { next(error); }
  });

  return router;
}
