export const announcementThemes=Object.freeze(['plain','christmas','winter','thanksgiving','new-year','valentines','easter','mothers-day','fathers-day','july-fourth','halloween','hanukkah']);
export const announcementTheme=value=>announcementThemes.includes(value)?value:'plain';
