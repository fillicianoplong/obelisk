/** Formats a date chip as plain text for Word (FR-63 date row). */
export function formatDateChip(dateTime: string, format: string): string {
  const date = new Date(dateTime);
  if (Number.isNaN(date.getTime())) {
    return dateTime;
  }
  const hour = date.getHours();
  const minute = date.getMinutes();
  const hour12 = ((hour + 11) % 12) + 1;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const minuteText = minute < 10 ? `0${minute}` : String(minute);
  const timeText = `${hour12}:${minuteText} ${ampm}`;

  const month = date.getMonth() + 1;
  const day = date.getDate();
  const year = date.getFullYear();
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const weekdayNames = [
    'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
  ];

  switch (format) {
    case 'windows-short':
      return `${month}/${day}/${year}`;
    case 'windows-long':
      return `${weekdayNames[date.getDay()]}, ${monthNames[month - 1]} ${day}, ${year}`;
    case 'month-day-year':
      return `${monthNames[month - 1]} ${day}, ${year}`;
    case 'day-month-year':
      return `${day} ${monthNames[month - 1]} ${year}`;
    case 'iso-date':
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    case 'short-date-time':
      return `${month}/${day}/${year} ${timeText}`;
    case 'time':
      return timeText;
    default:
      return `${month}/${day}/${year}`;
  }
}