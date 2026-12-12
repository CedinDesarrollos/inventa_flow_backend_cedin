import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';

dotenv.config();

import { prisma } from './lib/prisma';
import authRoutes from './routes/auth.routes';
import branchRoutes from './routes/branch.routes';
import professionalRoutes from './routes/professional.routes';
import insuranceRoutes from './routes/insurance.routes';
import patientRoutes from './routes/patient.routes';
import userRoutes from './routes/user.routes';
import systemSettingsRoutes from './routes/system-settings.routes';
import tagRoutes from './routes/tag.routes';
import templateRoutes from './routes/template.routes';
import serviceRoutes from './routes/service.routes';
import tariffRoutes from './routes/tariff.routes';
import appointmentRoutes from './routes/appointment.routes';
import availabilityRoutes from './routes/availability.routes';
import scheduleExceptionRoutes from './routes/schedule-exception.routes';
import path from 'path';
import clinicalRecordRoutes from './routes/clinical-record.routes';
import uploadRoutes from './routes/upload.routes';
import transactionRoutes from './routes/transaction.routes';
import medicalVisitRoutes from './routes/medical-visit.routes';
import reportsRoutes from './routes/reports.routes';
import conversationRoutes from './routes/conversation.routes';
import internalChatRoutes from './routes/internal-chat.routes';
import webhookRoutes from './routes/webhook.routes';
import reminderRoutes from './routes/reminder.routes';
import automationRoutes from './routes/automation.routes';
import whatsappRoutes from './routes/whatsapp.routes';
import medicationRoutes from './routes/medication.routes';
import cashCloseRoutes from './routes/cash-close.routes';
import costRoutes from './routes/cost.routes';
import productRoutes from './routes/product.routes';
import paymentRoutes from './routes/payment.routes';
import notificationRoutes from './routes/notification.routes';

import rateLimit from 'express-rate-limit';
import { authenticateToken, requireRole } from './middleware/auth.middleware';

// Rate Limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // Increased to avoid 429 during polling/data load
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    message: 'Demasiadas peticiones desde esta IP, por favor intente de nuevo en 15 minutos.'
});

const app = express();

// 1. Enable trust proxy for Railway
app.set('trust proxy', 1);

// 2. CORS - MUST be first to handle preflight for all routes/middleware
app.use(cors({
    origin: (origin, callback) => {
        const defaultOrigins = [
            'http://localhost:5173',
            'http://localhost:3000',
            'https://inventaflowfrontendcedin-production.up.railway.app'
        ];
        const envOrigins = (process.env.CORS_ORIGIN || '').split(',').map(o => o.trim()).filter(Boolean);
        const allowed = [...defaultOrigins, ...envOrigins];

        if (!origin || allowed.includes(origin) || allowed.includes(origin.replace(/\/$/, ''))) {
            callback(null, true);
        } else {
            console.warn(`Blocked by CORS: ${origin}. Allowed: ${allowed.join(', ')}`);
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept']
}));

// 3. Security Headers
app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// Public liveness check: register before authentication and rate limiting.
app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 4. Rate Limiting
app.use(limiter);

app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(express.json({ limit: '50mb' }));

// Serve Static Files (Uploads)
const defaultUploadDir = path.join(__dirname, '../public/uploads');
const uploadDir = process.env.UPLOAD_DIR || defaultUploadDir;

// Los adjuntos del chat interno (UPLOAD_DIR/.internal-chat) se descargan solo por /api/internal-chat/attachments:
// dotfiles: 'ignore' hace que express.static no los sirva, aunque la URL venga codificada.
app.use('/uploads', express.static(uploadDir, { dotfiles: 'ignore' }));

// DEBUG: Log all requests
app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] Incoming Request: ${req.method} ${req.url}`);
    next();
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/professionals', professionalRoutes);
app.use('/api/insurances', insuranceRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/users', userRoutes);
app.use('/api/system-settings', systemSettingsRoutes);
app.use('/api/tags', tagRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/tariffs', tariffRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/schedule-exceptions', scheduleExceptionRoutes);
app.use('/api/clinical-records', clinicalRecordRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/medical-visits', medicalVisitRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/internal-chat', internalChatRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/automations', automationRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/cash-close', cashCloseRoutes);
app.use('/api/products', productRoutes);
app.use('/api', paymentRoutes);
app.use('/api/medications', medicationRoutes);
app.use('/api', costRoutes);

// Database Check
app.get('/api/db-check', authenticateToken, requireRole(['ADMIN', 'DEVELOPER']), async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.json({ status: 'connected', database: 'PostgreSQL' });
    } catch (error) {
        console.error('Database connection failed:', error);
        res.status(500).json({ status: 'error', message: 'Database connection failed' });
    }
});

export { app };
