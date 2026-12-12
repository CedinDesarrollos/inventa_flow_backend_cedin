import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { authenticateToken, requireRole } from '../middleware/auth.middleware';
import {
    ANNOUNCEMENT_ROLES,
    chatUpload,
    createAnnouncement,
    downloadAttachment,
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
// Errores de subida (tipo no permitido, tamaño) como 400 con mensaje legible.
const attachment: RequestHandler = (req, res, next) =>
    chatUpload.single('file')(req, res, (error: unknown) => {
        if (!error) return next();
        const tooBig = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
        res.status(400).json({ error: tooBig ? 'El archivo supera los 20 MB' : error instanceof Error ? error.message : 'Archivo inválido' });
    });

router.post('/messages', attachment, sendMessage);
router.get('/attachments/:messageId', downloadAttachment);
router.post('/messages/:userId/read', markConversationRead);
router.get('/announcements', listAnnouncements);
router.post('/announcements', requireRole(ANNOUNCEMENT_ROLES), createAnnouncement);
router.post('/announcements/read', markAnnouncementsRead);

export default router;
