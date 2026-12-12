import { Router } from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.middleware';
import {
    ANNOUNCEMENT_ROLES,
    createAnnouncement,
    getUnread,
    listAnnouncements,
    listChatUsers,
    listConversations,
    listMessages,
    markAnnouncementsRead,
    markConversationRead,
    sendMessage
} from '../controllers/internal-chat.controller';

const router = Router();
router.use(authenticateToken);

router.get('/unread', getUnread);
router.get('/users', listChatUsers);
router.get('/conversations', listConversations);
router.get('/messages/:userId', listMessages);
router.post('/messages', sendMessage);
router.post('/messages/:userId/read', markConversationRead);
router.get('/announcements', listAnnouncements);
router.post('/announcements', requireRole(ANNOUNCEMENT_ROLES), createAnnouncement);
router.post('/announcements/read', markAnnouncementsRead);

export default router;
