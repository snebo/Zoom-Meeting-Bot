#ifndef MEETING_SDK_LINUX_SAMPLE_ZOOM_H
#define MEETING_SDK_LINUX_SAMPLE_ZOOM_H

#include <iostream>
#include <chrono>
#include <string>
#include <sstream>
#include <memory>
#include <unordered_set>

#include <jwt-cpp/jwt.h>

#include "Config.h"
#include "util/Singleton.h"
#include "util/Log.h"

#include "zoom_sdk.h"
#include "rawdata/zoom_rawdata_api.h"
#include "rawdata/rawdata_renderer_interface.h"

#include "meeting_service_components/meeting_audio_interface.h"
#include "meeting_service_components/meeting_participants_ctrl_interface.h"
#include "meeting_service_components/meeting_video_interface.h"
#include "setting_service_interface.h"

#ifdef _WIN32
#include "meeting_service_components/meeting_ui_ctrl_interface.h"
#endif

#include "meeting_service_components/meeting_chat_interface.h"
#include "meeting_service_components/meeting_participants_ctrl_interface.h"


#include "events/AuthServiceEvent.h"
#include "events/MeetingServiceEvent.h"
#include "events/MeetingReminderEvent.h"
#include "events/MeetingRecordingCtrlEvent.h"

#include "raw_record/ZoomSDKRendererDelegate.h"
#include "raw_record/ZoomSDKAudioRawDataDelegate.h"

#include "raw_send/ZoomSDKVideoSource.h"

using namespace std;
using namespace jwt;
using namespace ZOOMSDK;

typedef chrono::time_point<chrono::system_clock> time_point;

class Zoom : public Singleton<Zoom>, 
             public ZOOMSDK::IMeetingRecordingCtrlEvent,
             public ZOOMSDK::IMeetingParticipantsCtrlEvent
{
    friend class Singleton<Zoom>;

    Config m_config;
    string m_jwt;
    time_point m_iat;
    time_point m_exp;
    bool m_consentShown = false;
    bool m_recordingStarted = false;
    std::unordered_set<unsigned int> m_notifiedUsers;



    IMeetingService *m_meetingService = nullptr;
    IMeetingParticipantsController *m_participantsCtl = nullptr;
    ISettingService *m_settingService = nullptr;
    IAuthService *m_authService = nullptr;

    IMeetingChatController* m_chatController = nullptr;

    IZoomSDKRenderer *m_videoHelper = nullptr;
    ZoomSDKRendererDelegate *m_renderDelegate = nullptr;

    IZoomSDKAudioRawDataHelper *m_audioHelper = nullptr;
    ZoomSDKAudioRawDataDelegate *m_audioSource = nullptr;

    ZoomSDKVideoSource *m_videoSource = nullptr;


    // support import of imeetingrecorder
     void onRecordingStatus(ZOOMSDK::RecordingStatus status) override;
    void onCloudRecordingStatus(ZOOMSDK::RecordingStatus status) override;
    void onRecordPrivilegeChanged(bool bCanRec) override;
    void onLocalRecordingPrivilegeRequestStatus(ZOOMSDK::RequestLocalRecordingStatus status) override;
    void onRequestCloudRecordingResponse(ZOOMSDK::RequestStartCloudRecordingStatus status) override;
    void onLocalRecordingPrivilegeRequested(ZOOMSDK::IRequestLocalRecordingPrivilegeHandler* handler) override;
    void onStartCloudRecordingRequested(ZOOMSDK::IRequestStartCloudRecordingHandler* handler) override;
    void onCloudRecordingStorageFull(time_t gracePeriodDate) override;
    void onEnableAndStartSmartRecordingRequested(ZOOMSDK::IRequestEnableAndStartSmartRecordingHandler* handler) override;
    void onSmartRecordingEnableActionCallback(ZOOMSDK::ISmartRecordingEnableActionHandler* handler) override;
    void onTranscodingStatusChanged(ZOOMSDK::TranscodingStatus status, const zchar_t* path) override;

    // since we're inheriting from IMeetingParticipantsCtrlEvent
    void onUserLeft(IList<unsigned int>* lstUserID, const zchar_t* strUserList = nullptr) override;
    void onHostChangeNotification(unsigned int userId) override;
    void onLowOrRaiseHandStatusChanged(bool bLow, unsigned int userid) override;
    void onUserNamesChanged(IList<unsigned int>* lstUserID) override;
    void onCoHostChangeNotification(unsigned int userId, bool isCoHost) override;
    void onInvalidReclaimHostkey() override;
    void onAllHandsLowered() override;
    void onLocalRecordingStatusChanged(unsigned int user_id, ZOOMSDK::RecordingStatus status) override;
    void onAllowParticipantsRenameNotification(bool bAllow) override;
    void onAllowParticipantsUnmuteSelfNotification(bool bAllow) override;
    void onAllowParticipantsStartVideoNotification(bool bAllow) override;
    void onAllowParticipantsShareWhiteBoardNotification(bool bAllow) override;
    void onRequestLocalRecordingPrivilegeChanged(ZOOMSDK::LocalRecordingRequestPrivilegeStatus status) override;
    void onAllowParticipantsRequestCloudRecording(bool bAllow) override;
    void onInMeetingUserAvatarPathUpdated(unsigned int userID) override;
    void onParticipantProfilePictureStatusChange(bool bHidden) override;
    void onFocusModeStateChanged(bool bEnabled) override;
    void onFocusModeShareTypeChanged(ZOOMSDK::FocusModeShareType type) override;
    void onRobotRelationChanged(unsigned int authorizeUserID) override;
    void onVirtualNameTagStatusChanged(bool bOn, unsigned int userID) override;
    void onVirtualNameTagRosterInfoUpdated(unsigned int userID) override;


    SDKError createServices();
    void generateJWT(const string &key, const string &secret);

    function<void()> onAuth = [&]()
    {
        if (!m_meetingService) return;
        auto e = isMeetingStart() ? start() : join();
        string action = isMeetingStart() ? "start" : "join";

        if (Zoom::hasError(e, action + " a meeting")){exit(e);}
    };

    function<void()> onJoin = [&]()
    {
        Log::info("✅ connected and processing consent...");
        handleConsentAndRecording();
    };

public:
    Zoom() = default;
    virtual ~Zoom() {};
    void handleConsentAndRecording();
    bool IsHostOrCohost(unsigned int userId);
    void ShowRecordingConsent();

    void onUserJoin(IList<unsigned int>* lstUserID, const zchar_t* strUserList = nullptr) override;
    void SendConsentToUser(unsigned int userId);


    SDKError init();
    SDKError auth();
    SDKError config(int ac, char **av);
    SDKError join();
    SDKError start();
    SDKError leave();
    SDKError clean();
    SDKError startRawRecording();
    SDKError stopRawRecording();
    SDKError SendChatToUser(unsigned int recieverUserID, wchar_t* content);
    bool isMeetingStart();
    static bool hasError(SDKError e, const string &action = "");
};

#endif // MEETING_SDK_LINUX_SAMPLE_ZOOM_H
