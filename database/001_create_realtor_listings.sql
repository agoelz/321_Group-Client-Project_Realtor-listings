-- Schema script for the separate MySQL setup. It is not automatically run by Program.cs.
-- The active IAppDataStore still uses memory; see AmenityRepository for the current SQL read example.

-- Realtor listings: initial schema, based on API/Models/Entities.cs and services.
-- Target: MySQL 8.0.16+ (MySQL 8.4 recommended); InnoDB; run in Workbench.
-- For a NEW schema. No DROP statements. Existing tables cause an error intentionally.
-- Stop on the first error. DDL commits automatically; this is not a rollbackable migration.
-- IDs are application-generated Guid.ToString("D"); enum values are names, not integers.
-- DATETIME(6) values are UTC; the API must write UTC explicitly. DATE is a local stay date.
-- Non-null properties must be supplied by INSERTs; C# defaults are not SQL defaults.
-- Calculated Booking.NumberOfGuests/NumberOfNights stay calculated in C#.
-- CHECKs/FKs do NOT enforce overlapping bookings, eligibility, authorization, or transitions.
-- Read MYSQL_DRIVER_GUIDE.md before implementing writes. No real payments are processed.
-- Connection/session settings: use Unicode text, UTC timestamp convention, and strict SQL validation.
SET NAMES utf8mb4;
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';
-- Create/select the database before creating tables in dependency order.
CREATE DATABASE IF NOT EXISTS realtor_listings CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci;
USE realtor_listings;

-- Account/profile storage. Email is unique; PasswordHash stores a verifier, never a plaintext password.
CREATE TABLE `Customer` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `FirstName` VARCHAR(80) NOT NULL,
    `LastName` VARCHAR(80) NOT NULL,
    `Email` VARCHAR(254) NOT NULL,
    `PhoneNumber` VARCHAR(30) NOT NULL,
    `PasswordHash` VARCHAR(512) NOT NULL,
    `BillingAddress` VARCHAR(500) NOT NULL,
    `PreferredCommunicationMethod` VARCHAR(300) NOT NULL,
    `EmergencyContact` VARCHAR(300) NOT NULL,
    `AccountCreationDate` DATETIME(6) NOT NULL,
    `LastLoginDate` DATETIME(6) NULL,
    `AccountStatus` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    -- PRIMARY KEY identifies one row. UNIQUE rejects duplicates; FOREIGN KEY requires a related row.
    -- CHECK limits allowed values; indexes accelerate common lookups. RESTRICT preserves referenced history.
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_Customer_1` UNIQUE (`Email`),
    CONSTRAINT `ck_Customer_1` CHECK (PreferredCommunicationMethod IN ('Email','Phone','InApp')),
    CONSTRAINT `ck_Customer_2` CHECK (`AccountStatus` IN ('Active','Suspended','Deactivated'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Host profile owned by a Customer. Unique CustomerId limits each customer to one profile.
CREATE TABLE `Host` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `CustomerId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `FirstName` VARCHAR(80) NOT NULL,
    `LastName` VARCHAR(80) NOT NULL,
    `Email` VARCHAR(254) NOT NULL,
    `PhoneNumber` VARCHAR(30) NOT NULL,
    `HostDescription` TEXT NOT NULL,
    `DateRegistered` DATETIME(6) NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_Host_1` UNIQUE (`CustomerId`),
    CONSTRAINT `uq_Host_2` UNIQUE (`Email`),
    CONSTRAINT `fk_Host_CustomerId` FOREIGN KEY (`CustomerId`) REFERENCES `Customer` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `ck_Host_1` CHECK (CHAR_LENGTH(`HostDescription`) <= 2000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Listing owned by a Host. Price/location/policy columns correspond to the internal Rental model.
CREATE TABLE `Rental` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `HostId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `ListingTitle` VARCHAR(300) NOT NULL,
    `Description` TEXT NOT NULL,
    `PropertyType` VARCHAR(300) NOT NULL,
    `PropertyStatus` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `StreetAddress` VARCHAR(300) NOT NULL,
    `ApartmentNumber` VARCHAR(300) NULL,
    `City` VARCHAR(300) NOT NULL,
    `State` VARCHAR(300) NOT NULL,
    `ZipCode` VARCHAR(300) NOT NULL,
    `Latitude` DECIMAL(10,7) NULL,
    `Longitude` DECIMAL(10,7) NULL,
    `PropertyTimeZone` VARCHAR(300) NOT NULL,
    `MaximumGuests` INT NOT NULL,
    `SquareFootage` INT NULL,
    `NumberOfBeds` INT NOT NULL,
    `NumberOfBathrooms` DECIMAL(5,2) NOT NULL,
    `NightlyRate` DECIMAL(18,2) NOT NULL,
    `WeekendRate` DECIMAL(18,2) NULL,
    `CleaningFee` DECIMAL(18,2) NOT NULL,
    `SecurityDeposit` DECIMAL(18,2) NOT NULL,
    `LocalTaxRate` DECIMAL(18,10) NOT NULL,
    `CancellationPolicy` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `MinimumStayNights` INT NOT NULL,
    `MaximumStayNights` INT NOT NULL,
    `CheckInWindowStart` TIME(6) NOT NULL,
    `CheckInWindowEnd` TIME(6) NOT NULL,
    `CheckOutWindowStart` TIME(6) NOT NULL,
    `CheckOutWindowEnd` TIME(6) NOT NULL,
    `ParkingAvailability` VARCHAR(300) NOT NULL,
    `AccessibilityAccommodations` VARCHAR(300) NOT NULL,
    `PetPolicy` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `SmokingPolicy` VARCHAR(300) NOT NULL,
    `QuietHours` VARCHAR(300) NOT NULL,
    `EventRestrictions` VARCHAR(300) NOT NULL,
    `AccessInstructions` TEXT NOT NULL,
    `HouseRules` TEXT NOT NULL,
    `SleepingArrangements` TEXT NOT NULL,
    `SecurityFeatures` TEXT NOT NULL,
    `NearbyAttractions` TEXT NOT NULL,
    `InsuranceInformation` TEXT NOT NULL,
    `ListingCreationDate` DATETIME(6) NOT NULL,
    `LastUpdatedDate` DATETIME(6) NOT NULL,
    `PublishedDate` DATETIME(6) NULL,
    `InstantBookingEnabled` BOOLEAN NOT NULL,
    `CheckInMethod` VARCHAR(300) NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `fk_Rental_HostId` FOREIGN KEY (`HostId`) REFERENCES `Host` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `ck_Rental_1` CHECK (MaximumGuests BETWEEN 1 AND 100),
    CONSTRAINT `ck_Rental_2` CHECK (SquareFootage IS NULL OR SquareFootage BETWEEN 1 AND 1000000),
    CONSTRAINT `ck_Rental_3` CHECK (NumberOfBeds BETWEEN 1 AND 100),
    CONSTRAINT `ck_Rental_4` CHECK (NumberOfBathrooms BETWEEN 0.5 AND 100),
    CONSTRAINT `ck_Rental_5` CHECK (NightlyRate BETWEEN 0.01 AND 1000000),
    CONSTRAINT `ck_Rental_6` CHECK (WeekendRate IS NULL OR WeekendRate BETWEEN 0.01 AND 1000000),
    CONSTRAINT `ck_Rental_7` CHECK (CleaningFee BETWEEN 0 AND 1000000),
    CONSTRAINT `ck_Rental_8` CHECK (SecurityDeposit BETWEEN 0 AND 1000000),
    CONSTRAINT `ck_Rental_9` CHECK (LocalTaxRate BETWEEN 0 AND 1),
    CONSTRAINT `ck_Rental_10` CHECK (MinimumStayNights >= 1 AND MaximumStayNights >= MinimumStayNights AND MaximumStayNights <= 365),
    CONSTRAINT `ck_Rental_11` CHECK (CheckInWindowStart >= '00:00:00' AND CheckInWindowStart < CheckInWindowEnd AND CheckInWindowEnd < '24:00:00'),
    CONSTRAINT `ck_Rental_12` CHECK (CheckOutWindowStart >= '00:00:00' AND CheckOutWindowStart < CheckOutWindowEnd AND CheckOutWindowEnd < '24:00:00'),
    CONSTRAINT `ck_Rental_13` CHECK (Latitude IS NULL OR Latitude BETWEEN -90 AND 90),
    CONSTRAINT `ck_Rental_14` CHECK (Longitude IS NULL OR Longitude BETWEEN -180 AND 180),
    CONSTRAINT `ck_Rental_15` CHECK (CHAR_LENGTH(`Description`) <= 4000),
    CONSTRAINT `ck_Rental_16` CHECK (`PropertyStatus` IN ('Draft','PendingReview','Active','Suspended')),
    CONSTRAINT `ck_Rental_17` CHECK (`CancellationPolicy` IN ('Flexible','NonRefundable')),
    CONSTRAINT `ck_Rental_18` CHECK (`PetPolicy` IN ('NotAllowed','Allowed')),
    CONSTRAINT `ck_Rental_19` CHECK (CHAR_LENGTH(`AccessInstructions`) <= 4000),
    CONSTRAINT `ck_Rental_20` CHECK (CHAR_LENGTH(`HouseRules`) <= 4000),
    CONSTRAINT `ck_Rental_21` CHECK (CHAR_LENGTH(`SleepingArrangements`) <= 4000),
    CONSTRAINT `ck_Rental_22` CHECK (CHAR_LENGTH(`SecurityFeatures`) <= 4000),
    CONSTRAINT `ck_Rental_23` CHECK (CHAR_LENGTH(`NearbyAttractions`) <= 4000),
    CONSTRAINT `ck_Rental_24` CHECK (CHAR_LENGTH(`InsuranceInformation`) <= 4000),
    CONSTRAINT `ck_Rental_25` CHECK (`InstantBookingEnabled` IN (0,1)),
    INDEX `ix_Rental_1` (`PropertyStatus`, `City`, `NightlyRate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Reusable amenity catalog with unique names.
CREATE TABLE `Amenity` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `Name` VARCHAR(100) NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_Amenity_1` UNIQUE (`Name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Join table for the many-to-many rental/amenity relationship; each pair must be unique.
CREATE TABLE `RentalAmenity` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `RentalId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `AmenityId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_RentalAmenity_1` UNIQUE (`RentalId`, `AmenityId`),
    CONSTRAINT `fk_RentalAmenity_RentalId` FOREIGN KEY (`RentalId`) REFERENCES `Rental` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_RentalAmenity_AmenityId` FOREIGN KEY (`AmenityId`) REFERENCES `Amenity` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Per-rental nightly override with an exclusive end date. Services must still prevent overlaps.
CREATE TABLE `RentalSeasonalRate` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `RentalId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `StartDate` DATE NOT NULL,
    `EndDate` DATE NOT NULL,
    `NightlyRate` DECIMAL(18,2) NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `fk_RentalSeasonalRate_RentalId` FOREIGN KEY (`RentalId`) REFERENCES `Rental` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `ck_RentalSeasonalRate_1` CHECK (DATEDIFF(EndDate, StartDate) BETWEEN 1 AND 365),
    CONSTRAINT `ck_RentalSeasonalRate_2` CHECK (NightlyRate BETWEEN 0.01 AND 1000000),
    INDEX `ix_RentalSeasonalRate_1` (`RentalId`, `StartDate`, `EndDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Reservation and immutable-at-booking price/policy snapshot, linked to its customer and rental.
CREATE TABLE `Booking` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `CustomerId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `RentalId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `BookingCreationDate` DATETIME(6) NOT NULL,
    `CheckInDate` DATE NOT NULL,
    `CheckOutDate` DATE NOT NULL,
    `NumberOfAdults` INT NOT NULL,
    `NumberOfChildren` INT NOT NULL,
    `NumberOfInfants` INT NOT NULL,
    `NumberOfPets` INT NOT NULL,
    `SpecialRequests` TEXT NULL,
    `NightlyRateAtBooking` DECIMAL(18,2) NOT NULL,
    `AccommodationTotal` DECIMAL(18,2) NOT NULL,
    `CleaningFee` DECIMAL(18,2) NOT NULL,
    `SecurityDeposit` DECIMAL(18,2) NOT NULL,
    `Taxes` DECIMAL(18,2) NOT NULL,
    `Discounts` DECIMAL(18,2) NOT NULL,
    `TotalBookingAmount` DECIMAL(18,2) NOT NULL,
    `CancellationPolicy` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `BookingStatus` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `CancellationDate` DATETIME(6) NULL,
    `CancellationReason` VARCHAR(1000) NULL,
    `GuestConfirmation` BOOLEAN NOT NULL,
    `CheckInCompletionStatus` BOOLEAN NOT NULL,
    `CheckOutCompletionStatus` BOOLEAN NOT NULL,
    PRIMARY KEY (`Id`),
    -- Composite unique keys allow Payment/Review/Notification to reference a booking together with its owner.
    CONSTRAINT `uq_Booking_1` UNIQUE (`Id`, `CustomerId`),
    CONSTRAINT `uq_Booking_2` UNIQUE (`Id`, `CustomerId`, `RentalId`),
    CONSTRAINT `fk_Booking_CustomerId` FOREIGN KEY (`CustomerId`) REFERENCES `Customer` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_Booking_RentalId` FOREIGN KEY (`RentalId`) REFERENCES `Rental` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `ck_Booking_1` CHECK (DATEDIFF(CheckOutDate, CheckInDate) BETWEEN 1 AND 365),
    CONSTRAINT `ck_Booking_2` CHECK (NumberOfAdults BETWEEN 1 AND 100),
    CONSTRAINT `ck_Booking_3` CHECK (NumberOfChildren BETWEEN 0 AND 100),
    CONSTRAINT `ck_Booking_4` CHECK (NumberOfInfants BETWEEN 0 AND 100),
    CONSTRAINT `ck_Booking_5` CHECK (NumberOfPets BETWEEN 0 AND 10),
    CONSTRAINT `ck_Booking_6` CHECK (NumberOfAdults + NumberOfChildren + NumberOfInfants <= 100),
    CONSTRAINT `ck_Booking_7` CHECK (GuestConfirmation = 1),
    CONSTRAINT `ck_Booking_8` CHECK (NightlyRateAtBooking > 0),
    CONSTRAINT `ck_Booking_9` CHECK (AccommodationTotal > 0),
    CONSTRAINT `ck_Booking_10` CHECK (CleaningFee >= 0 AND SecurityDeposit >= 0 AND Taxes >= 0 AND Discounts >= 0),
    CONSTRAINT `ck_Booking_11` CHECK (TotalBookingAmount >= 0 AND TotalBookingAmount = AccommodationTotal + CleaningFee + SecurityDeposit + Taxes - Discounts),
    CONSTRAINT `ck_Booking_12` CHECK (BookingStatus <> 'Cancelled' OR (CancellationDate IS NOT NULL AND CancellationReason IS NOT NULL AND CHAR_LENGTH(TRIM(CancellationReason)) > 0)),
    CONSTRAINT `ck_Booking_13` CHECK (BookingStatus <> 'Completed' OR (CheckInCompletionStatus = 1 AND CheckOutCompletionStatus = 1)),
    CONSTRAINT `ck_Booking_14` CHECK (CheckOutCompletionStatus = 0 OR CheckInCompletionStatus = 1),
    CONSTRAINT `ck_Booking_15` CHECK (CHAR_LENGTH(`SpecialRequests`) <= 2000),
    CONSTRAINT `ck_Booking_16` CHECK (`CancellationPolicy` IN ('Flexible','NonRefundable')),
    CONSTRAINT `ck_Booking_17` CHECK (`BookingStatus` IN ('Pending','Confirmed','Cancelled','Completed','NoShow')),
    CONSTRAINT `ck_Booking_18` CHECK (`GuestConfirmation` IN (0,1)),
    CONSTRAINT `ck_Booking_19` CHECK (`CheckInCompletionStatus` IN (0,1)),
    CONSTRAINT `ck_Booking_20` CHECK (`CheckOutCompletionStatus` IN (0,1)),
    INDEX `ix_Booking_1` (`RentalId`, `BookingStatus`, `CheckInDate`, `CheckOutDate`),
    INDEX `ix_Booking_2` (`CustomerId`, `BookingCreationDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Simulated charge attempt and cumulative refund. Composite FK keeps its customer aligned with its booking.
CREATE TABLE `Payment` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `BookingId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `CustomerId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `PaymentMethod` VARCHAR(300) NOT NULL,
    `PaymentAmount` DECIMAL(18,2) NOT NULL,
    `Currency` VARCHAR(3) NOT NULL,
    `PaymentDate` DATETIME(6) NOT NULL,
    `PaymentStatus` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `TransactionType` VARCHAR(300) NOT NULL,
    `InvoiceReceiptNumber` VARCHAR(64) NOT NULL,
    `PaymentProviderTransactionId` VARCHAR(255) NULL,
    `RefundAmount` DECIMAL(18,2) NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_Payment_1` UNIQUE (`InvoiceReceiptNumber`),
    CONSTRAINT `uq_Payment_2` UNIQUE (`PaymentProviderTransactionId`),
    CONSTRAINT `fk_Payment_booking_owner` FOREIGN KEY (`BookingId`, `CustomerId`) REFERENCES `Booking` (`Id`, `CustomerId`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `ck_Payment_1` CHECK (PaymentAmount > 0),
    CONSTRAINT `ck_Payment_2` CHECK (RefundAmount BETWEEN 0 AND PaymentAmount),
    CONSTRAINT `ck_Payment_3` CHECK (PaymentMethod = 'Simulated' AND Currency = 'USD' AND TransactionType = 'Charge'),
    CONSTRAINT `ck_Payment_4` CHECK (`PaymentStatus` IN ('Pending','Succeeded','Failed','Refunded','PartiallyRefunded')),
    INDEX `ix_Payment_1` (`BookingId`, `PaymentDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Completed-stay feedback. Unique BookingId prevents duplicates; composite FK aligns customer/rental IDs.
CREATE TABLE `Review` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `CustomerId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `RentalId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `BookingId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `OverallRating` INT NOT NULL,
    `CleanlinessRating` INT NOT NULL,
    `AccuracyRating` INT NOT NULL,
    `CommunicationRating` INT NOT NULL,
    `LocationRating` INT NOT NULL,
    `ValueRating` INT NOT NULL,
    `ReviewComments` TEXT NOT NULL,
    `ReviewSubmissionDate` DATETIME(6) NOT NULL,
    `HostResponse` TEXT NULL,
    `IsHidden` BOOLEAN NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_Review_1` UNIQUE (`BookingId`),
    CONSTRAINT `fk_Review_booking_owner_rental` FOREIGN KEY (`BookingId`, `CustomerId`, `RentalId`) REFERENCES `Booking` (`Id`, `CustomerId`, `RentalId`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `ck_Review_1` CHECK (OverallRating BETWEEN 1 AND 5),
    CONSTRAINT `ck_Review_2` CHECK (CleanlinessRating BETWEEN 1 AND 5),
    CONSTRAINT `ck_Review_3` CHECK (AccuracyRating BETWEEN 1 AND 5),
    CONSTRAINT `ck_Review_4` CHECK (CommunicationRating BETWEEN 1 AND 5),
    CONSTRAINT `ck_Review_5` CHECK (LocationRating BETWEEN 1 AND 5),
    CONSTRAINT `ck_Review_6` CHECK (ValueRating BETWEEN 1 AND 5),
    CONSTRAINT `ck_Review_7` CHECK (CHAR_LENGTH(`ReviewComments`) <= 4000),
    CONSTRAINT `ck_Review_8` CHECK (CHAR_LENGTH(`HostResponse`) <= 4000),
    CONSTRAINT `ck_Review_9` CHECK (`IsHidden` IN (0,1)),
    INDEX `ix_Review_1` (`RentalId`, `IsHidden`, `ReviewSubmissionDate`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Image URL and display metadata; no binary files are stored in this table.
CREATE TABLE `RentalPhoto` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `RentalId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `ImageUrl` TEXT NOT NULL,
    `Caption` VARCHAR(300) NOT NULL,
    `DisplayOrder` INT NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `fk_RentalPhoto_RentalId` FOREIGN KEY (`RentalId`) REFERENCES `Rental` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `ck_RentalPhoto_1` CHECK (DisplayOrder BETWEEN 0 AND 1000),
    CONSTRAINT `ck_RentalPhoto_2` CHECK (CHAR_LENGTH(`ImageUrl`) <= 2048),
    INDEX `ix_RentalPhoto_1` (`RentalId`, `DisplayOrder`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Manual availability block, unique per rental/date. Actual reserved dates come from bookings.
CREATE TABLE `RentalDateBlock` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `RentalId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `Date` DATE NOT NULL,
    `BlockedReason` VARCHAR(500) NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_RentalDateBlock_1` UNIQUE (`RentalId`, `Date`),
    CONSTRAINT `fk_RentalDateBlock_RentalId` FOREIGN KEY (`RentalId`) REFERENCES `Rental` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Recorded event for a customer, optionally linked to that customer's booking.
CREATE TABLE `Notification` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `CustomerId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `NotificationType` VARCHAR(300) NOT NULL,
    `DeliveryMethod` VARCHAR(300) NOT NULL,
    `DeliveryStatus` VARCHAR(300) NOT NULL,
    `SentDate` DATETIME(6) NULL,
    `BookingId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `fk_Notification_CustomerId` FOREIGN KEY (`CustomerId`) REFERENCES `Customer` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_Notification_booking_owner` FOREIGN KEY (`BookingId`, `CustomerId`) REFERENCES `Booking` (`Id`, `CustomerId`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    INDEX `ix_Notification_1` (`CustomerId`, `Id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Saved rental owned by a customer; unique pair prevents saving the same rental twice.
CREATE TABLE `Favorite` (
    `Id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `CustomerId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `RentalId` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `DateSaved` DATETIME(6) NOT NULL,
    PRIMARY KEY (`Id`),
    CONSTRAINT `uq_Favorite_1` UNIQUE (`CustomerId`, `RentalId`),
    CONSTRAINT `fk_Favorite_CustomerId` FOREIGN KEY (`CustomerId`) REFERENCES `Customer` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_Favorite_RentalId` FOREIGN KEY (`RentalId`) REFERENCES `Rental` (`Id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    INDEX `ix_Favorite_1` (`CustomerId`, `DateSaved`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci;

-- Seed reference data only; no customers, passwords, or pretend reservations.
-- Insert only reference amenities with stable SQL IDs; in-memory seeds generate their own IDs.
INSERT INTO `Amenity` (`Id`, `Name`) VALUES
('00000000-0000-0000-0000-000000000001', 'Wi-Fi'),
('00000000-0000-0000-0000-000000000002', 'Linens'),
('00000000-0000-0000-0000-000000000003', 'AC'),
('00000000-0000-0000-0000-000000000004', 'Washer'),
('00000000-0000-0000-0000-000000000005', 'Dryer');

-- Display a brief verification listing after schema creation.
SHOW TABLES;
SELECT `Id`, `Name` FROM `Amenity` ORDER BY `Name`;
