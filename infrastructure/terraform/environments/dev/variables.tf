variable "project_name" {
  description = "Name of the project"
  type        = string
}

variable "aws_region" {
  description = "AWS region"
  type        = string
}

variable "vpc_cidr" {
  description = "CIDR block for VPC"
  type        = string
}

variable "zone-1" {
  default = "ap-south-1a"
}
variable "zone-2" {
  default = "ap-south-1b"
}
