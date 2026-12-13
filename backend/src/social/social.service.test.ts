import { beforeEach, describe, expect, it } from "vitest";
import { InMemorySocialRepository } from "./in-memory-social.repository.js";
import { SocialError } from "./social.errors.js";
import { SocialService } from "./social.service.js";

async function expectSocialError(
  promise: Promise<unknown>,
  statusCode: number,
  code: SocialError["code"],
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: "SocialError",
    statusCode,
    code,
  });
}

describe("SocialService", () => {
  let repository: InMemorySocialRepository;
  let service: SocialService;

  beforeEach(() => {
    repository = new InMemorySocialRepository();
    service = new SocialService(repository);
  });

  describe("Friends management", () => {
    it("creates a pending friend request between two distinct users", async () => {
      const request = await service.sendFriendRequest("alice", "bob");
      expect(request.requesterId).toBe("alice");
      expect(request.addresseeId).toBe("bob");
      expect(request.status).toBe("PENDING");
      expect(request.id.length).toBeGreaterThan(0);
    });

    it("rejects sending a friend request to oneself with 400", async () => {
      await expectSocialError(
        service.sendFriendRequest("alice", "alice"),
        400,
        "SELF_FRIEND_REQUEST",
      );
    });

    it("rejects duplicate outgoing and reverse pending friend requests with 409", async () => {
      await service.sendFriendRequest("alice", "bob");

      await expectSocialError(
        service.sendFriendRequest("alice", "bob"),
        409,
        "DUPLICATE_FRIEND_REQUEST",
      );
      await expectSocialError(
        service.sendFriendRequest("bob", "alice"),
        409,
        "DUPLICATE_FRIEND_REQUEST",
      );
    });

    it("only allows the addressee to accept a friend request", async () => {
      const request = await service.sendFriendRequest("alice", "bob");

      await expectSocialError(
        service.acceptFriendRequest("alice", request.id),
        403,
        "FORBIDDEN_ACTION",
      );
      await expectSocialError(
        service.acceptFriendRequest("charlie", request.id),
        403,
        "FORBIDDEN_ACTION",
      );

      const accepted = await service.acceptFriendRequest("bob", request.id);
      expect(accepted.request.status).toBe("ACCEPTED");

      const aliceFriends = await service.listFriends("alice");
      const bobFriends = await service.listFriends("bob");
      expect(aliceFriends).toHaveLength(1);
      expect(aliceFriends[0]?.userId).toBe("bob");
      expect(aliceFriends[0]?.status).toBe("OFFLINE");
      expect(bobFriends).toHaveLength(1);
      expect(bobFriends[0]?.userId).toBe("alice");
    });

    it("rejects sending a request to someone who is already a friend with 409", async () => {
      const request = await service.sendFriendRequest("alice", "bob");
      await service.acceptFriendRequest("bob", request.id);

      await expectSocialError(
        service.sendFriendRequest("alice", "bob"),
        409,
        "ALREADY_FRIENDS",
      );
      await expectSocialError(
        service.sendFriendRequest("bob", "alice"),
        409,
        "ALREADY_FRIENDS",
      );
    });

    it("only allows the addressee to decline a request and allows re-requesting later", async () => {
      const request = await service.sendFriendRequest("alice", "bob");

      await expectSocialError(
        service.declineFriendRequest("alice", request.id),
        403,
        "FORBIDDEN_ACTION",
      );

      const declined = await service.declineFriendRequest("bob", request.id);
      expect(declined.status).toBe("DECLINED");

      await expectSocialError(
        service.acceptFriendRequest("bob", request.id),
        409,
        "FRIEND_REQUEST_ALREADY_RESOLVED",
      );

      const retry = await service.sendFriendRequest("alice", "bob");
      expect(retry.status).toBe("PENDING");
      expect(retry.id).not.toBe(request.id);
    });

    it("only allows the requester to cancel a pending request", async () => {
      const request = await service.sendFriendRequest("alice", "bob");

      await expectSocialError(
        service.cancelFriendRequest("bob", request.id),
        403,
        "FORBIDDEN_ACTION",
      );

      await service.cancelFriendRequest("alice", request.id);
      const pending = await service.listFriendRequests("alice", {
        status: "PENDING",
      });
      expect(pending).toHaveLength(0);
    });

    it("removes an existing friendship for both users and rejects unknown removals", async () => {
      const request = await service.sendFriendRequest("alice", "bob");
      await service.acceptFriendRequest("bob", request.id);

      await service.removeFriend("alice", "bob");
      expect(await service.listFriends("alice")).toHaveLength(0);
      expect(await service.listFriends("bob")).toHaveLength(0);

      await expectSocialError(
        service.removeFriend("alice", "bob"),
        404,
        "FRIENDSHIP_NOT_FOUND",
      );
      await expectSocialError(
        service.removeFriend("alice", "alice"),
        400,
        "SELF_FRIEND_REMOVAL",
      );
    });

    it("enriches friend summaries with each friend's current profile status", async () => {
      const request = await service.sendFriendRequest("alice", "bob");
      await service.acceptFriendRequest("bob", request.id);
      await service.updateUserStatus("bob", {
        status: "DND",
        customStatus: "In a meeting",
      });

      const friends = await service.listFriends("alice");
      expect(friends).toHaveLength(1);
      expect(friends[0]?.userId).toBe("bob");
      expect(friends[0]?.status).toBe("DND");
      expect(friends[0]?.customStatus).toBe("In a meeting");
      expect(friends[0]?.statusUpdatedAt).not.toBeNull();
    });
  });

  describe("Profile status management", () => {
    it("defaults to OFFLINE with no custom status", async () => {
      const status = await service.getUserStatus("new-user");
      expect(status).toEqual({
        userId: "new-user",
        status: "OFFLINE",
        customStatus: null,
        updatedAt: null,
      });
    });

    it("updates status and customStatus and supports partial updates", async () => {
      const first = await service.updateUserStatus("alice", {
        status: "ONLINE",
        customStatus: "  Working on microservices  ",
      });
      expect(first.status).toBe("ONLINE");
      expect(first.customStatus).toBe("Working on microservices");
      expect(first.updatedAt).not.toBeNull();

      const second = await service.updateUserStatus("alice", {
        status: "IDLE",
      });
      expect(second.status).toBe("IDLE");
      expect(second.customStatus).toBe("Working on microservices");

      const third = await service.updateUserStatus("alice", {
        customStatus: "   ",
      });
      expect(third.status).toBe("IDLE");
      expect(third.customStatus).toBeNull();
    });

    it("enforces the 128-character maximum length for customStatus", async () => {
      const maxValid = "a".repeat(128);
      const saved = await service.updateUserStatus("alice", {
        status: "ONLINE",
        customStatus: maxValid,
      });
      expect(saved.customStatus).toBe(maxValid);

      await expectSocialError(
        service.updateUserStatus("alice", { customStatus: "a".repeat(129) }),
        400,
        "VALIDATION_ERROR",
      );
    });

    it("returns batch statuses in deduplicated order with defaults for unknown users", async () => {
      await service.updateUserStatus("alice", {
        status: "ONLINE",
        customStatus: "Ready",
      });

      const statuses = await service.getUserStatuses(["alice", "bob", "alice"]);
      expect(statuses).toHaveLength(2);
      expect(statuses[0]?.userId).toBe("alice");
      expect(statuses[0]?.status).toBe("ONLINE");
      expect(statuses[0]?.customStatus).toBe("Ready");
      expect(statuses[1]?.userId).toBe("bob");
      expect(statuses[1]?.status).toBe("OFFLINE");
      expect(statuses[1]?.customStatus).toBeNull();
    });
  });
});
