export const announcementThemes=Object.freeze(['plain','christmas','winter','thanksgiving','new-year','valentines']);
export const announcementTheme=value=>announcementThemes.includes(value)?value:'plain';
