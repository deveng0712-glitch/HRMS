import Notification from '../models/Notification.js';

const publishNotificationUpdate = (io, notification) => {
  io?.to(`notifications:${notification.user}`).emit('notifications:updated', notification.toObject());
};

export const getNotifications = async (req, res) => {
  const items = await Notification.find({ user: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: items });
};

export const markAsRead = async (req, res) => {
  const item = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { isRead: true },
    { returnDocument: 'after' }
  );
  if (!item) {
    return res.status(404).json({ success: false, message: 'Notification not found' });
  }

  publishNotificationUpdate(req.app.get('io'), item);
  res.json({ success: true, data: item });
};
